"use client";

import {
  AssistantRuntimeProvider,
  type ChatModelAdapter,
  type ThreadMessage,
  useAui,
  useLocalRuntime,
} from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { formatObaritoContent } from "@/lib/obarito-result";
import { useState, type FC } from "react";
import { MicIcon, PlusIcon, PanelLeftIcon } from "lucide-react";

const toMessages = (messages: readonly ThreadMessage[]) =>
  messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role,
      text: message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join(""),
    }));

const obaritoAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal }) {
    const conversationId =
      window.sessionStorage.getItem("obarito-conversation-id") ??
      crypto.randomUUID();
    window.sessionStorage.setItem("obarito-conversation-id", conversationId);

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages: toMessages(messages),
        conversationId,
        guest: true,
      }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body) {
      let detail = "";
      try {
        const data = await response.json();
        if (typeof data.error === "string") {
          detail = ` ${data.error}`;
        } else if (data.error && typeof data.error === "object") {
          const error = data.error as {
            code?: unknown;
            detail?: unknown;
          };
          const code = typeof error.code === "string" ? error.code : undefined;
          const detailText =
            typeof error.detail === "string" ? ` ${error.detail}` : "";
          detail = code ? ` ${code}${detailText}` : ` (${response.status})`;
        } else {
          detail = ` (${response.status})`;
        }
      } catch {
        detail = ` (${response.status})`;
      }
      throw new Error(`OBARITO Intelligence unavailable.${detail}`);
    }

    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let raw = "";
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (!done) raw += value;
      const lines = raw.split(/\r?\n/);
      raw = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("data:")) {
          const data = trimmed.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const payload = JSON.parse(data) as {
              choices?: Array<{
                delta?: { content?: unknown };
                message?: { content?: unknown };
                text?: unknown;
              }>;
            };
            const choice = payload.choices?.[0];
            const delta =
              (typeof choice?.delta?.content === "string"
                ? choice.delta.content
                : "") ||
              (typeof choice?.message?.content === "string"
                ? choice.message.content
                : "") ||
              (typeof choice?.text === "string" ? choice.text : "");
            text += delta;
          } catch {}
        } else if (trimmed) {
          text += `${line}\n`;
        }
      }
      yield {
        content: [{ type: "text", text: formatObaritoContent(text) }],
      };
      if (done) {
        if (raw) {
          text += raw;
          yield {
            content: [{ type: "text", text: formatObaritoContent(text) }],
          };
        }
        return;
      }
    }
  },
};

type Presentation = "simple" | "conversation";

type SpeechRecognitionResultEventLike = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const VoiceControl: FC = () => {
  const aui = useAui();
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Voice");

  const toggle = async () => {
    if (active) {
      setActive(false);
      setStatus("Voice");
      return;
    }
    if (!window.isSecureContext) {
      setStatus("HTTPS required");
      return;
    }
    const globals = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition =
      globals.SpeechRecognition ?? globals.webkitSpeechRecognition;
    if (!Recognition) {
      setStatus("Not supported");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      setStatus("Permission denied");
      return;
    }
    const recognition = new Recognition() as unknown as SpeechRecognitionLike;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = navigator.language || "en";
    recognition.onresult = (event) => {
      let transcript = "";
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index += 1
      ) {
        const result = event.results[index];
        if (result.isFinal) transcript += result[0].transcript;
      }
      if (transcript.trim()) {
        aui.composer.setText(transcript.trim());
        void aui.composer.send();
      }
    };
    recognition.onerror = (event) => {
      setStatus(event.error === "not-allowed" ? "Permission denied" : "Voice");
      setActive(false);
    };
    recognition.onend = () => {
      setActive(false);
      setStatus("Voice");
    };
    setActive(true);
    setStatus("Listening");
    recognition.start();
  };

  return (
    <button
      type="button"
      className={`flex size-9 items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none ${
        active
          ? "border-[#7d1f3b] bg-[#7d1f3b] text-white"
          : "border-[#d9adb9] bg-white/80 text-[#7d1f3b]"
      }`}
      aria-label={active ? "Stop voice input" : "Start voice input"}
      title={status}
      onClick={() => void toggle()}
    >
      <MicIcon className={`size-4 ${active ? "animate-pulse" : ""}`} />
    </button>
  );
};

const FooterActions: FC = () => {
  const aui = useAui();
  const start = (prompt: string) => {
    aui.composer.setText(prompt);
    void aui.composer.send();
  };
  return (
    <footer className="absolute bottom-1 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-1 rounded-full border border-[#ead8dd] bg-white/80 px-2 py-1 text-xs text-[#7d5260] shadow-sm sm:flex">
      {[
        ["About", "Tell me about OBARITO in my language."],
        ["Contact", "How can I contact OBARITO support?"],
        ["Feedback", "I want to give OBARITO feedback."],
        ["Report", "Help me report an issue or concern."],
        ["Privacy", "Explain OBARITO's privacy information."],
        ["Terms", "Explain OBARITO's terms in plain language."],
        [
          "What's New",
          "Summarize OBARITO's released and planned capabilities.",
        ],
      ].map(([label, prompt]) => (
        <button
          key={label}
          type="button"
          className="rounded-full px-2 py-1 hover:bg-[#f7edf0] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
          onClick={() => start(prompt)}
        >
          {label}
        </button>
      ))}
    </footer>
  );
};

type ConversationSummary = {
  conversationId: string;
  title?: string;
  updatedAt?: string;
};

const ConversationHistory: FC<{
  items: ConversationSummary[];
  search: string;
  onSearch: (value: string) => void;
  onReload: () => void;
}> = ({ items, search, onSearch, onReload }) => {
  const aui = useAui();
  const openConversation = async (conversationId: string) => {
    const response = await fetch(
      `/api/conversations/${encodeURIComponent(conversationId)}`,
    );
    if (!response.ok) return;
    const messages = (await response.json()) as Array<{
      text?: string;
      role?: string;
      isCreatedByUser?: boolean;
      sender?: string;
    }>;
    void aui.threads.switchToNewThread();
    window.setTimeout(() => {
      for (const message of messages) {
        if (typeof message.text !== "string") continue;
        aui.thread.append({
          role:
            message.isCreatedByUser === true ||
            message.role === "user" ||
            message.sender === "User"
              ? "user"
              : "assistant",
          content: [{ type: "text", text: message.text }],
        });
      }
    }, 0);
  };
  const renameConversation = async (item: ConversationSummary) => {
    const title = window.prompt("Conversation title", item.title ?? "");
    if (!title?.trim()) return;
    await fetch("/api/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversationId: item.conversationId,
        title: title.trim(),
      }),
    });
    onReload();
  };
  const deleteConversation = async (item: ConversationSummary) => {
    if (!window.confirm(`Delete "${item.title ?? "this conversation"}"?`)) {
      return;
    }
    await fetch("/api/conversations", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ arg: { conversationId: item.conversationId } }),
    });
    onReload();
  };

  return (
    <div className="mt-5">
      <label className="sr-only" htmlFor="conversation-search">
        Search conversations
      </label>
      <input
        id="conversation-search"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onReload();
        }}
        placeholder="Search conversations"
        className="mb-3 w-full rounded-lg border border-[#ead8dd] bg-white px-3 py-2 text-sm outline-none focus:border-[#a84c69] focus:ring-2 focus:ring-[#a84c69]/20"
      />
      <p className="mb-2 px-2 text-xs font-semibold tracking-[0.14em] text-[#a47784] uppercase">
        Recent
      </p>
      <div className="space-y-1">
        {items.map((item) => (
          <div
            key={item.conversationId}
            className="group flex items-center rounded-xl hover:bg-[#f7edf0]"
          >
            <button
              type="button"
              className="min-w-0 flex-1 px-3 py-2.5 text-left"
              onClick={() => void openConversation(item.conversationId)}
            >
              <span className="block truncate text-sm text-[#6f1d34]">
                {item.title ?? "New conversation"}
              </span>
            </button>
            <button
              type="button"
              className="px-2 py-2 text-xs text-[#8d5c69] hover:text-[#7d1f3b]"
              aria-label={`Rename ${item.title ?? "conversation"}`}
              onClick={() => void renameConversation(item)}
            >
              Edit
            </button>
            <button
              type="button"
              className="px-2 py-2 text-xs text-[#8d5c69] hover:text-[#8b1d36]"
              aria-label={`Delete ${item.title ?? "conversation"}`}
              onClick={() => void deleteConversation(item)}
            >
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

const PresentationSwitch: FC<{
  value: Presentation;
  onChange: (value: Presentation) => void;
}> = ({ value, onChange }) => (
  <div
    className="flex rounded-full border border-[#d9adb9] bg-white/80 p-1 shadow-sm"
    role="group"
    aria-label="Chat presentation"
  >
    <button
      type="button"
      className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
        value === "simple"
          ? "bg-[#7d1f3b] text-white"
          : "text-[#6f4350] hover:text-[#7d1f3b]"
      }`}
      aria-pressed={value === "simple"}
      onClick={() => onChange("simple")}
    >
      Simple
    </button>
    <button
      type="button"
      className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
        value === "conversation"
          ? "bg-[#7d1f3b] text-white"
          : "text-[#6f4350] hover:text-[#7d1f3b]"
      }`}
      aria-pressed={value === "conversation"}
      onClick={() => onChange("conversation")}
    >
      Conversation
    </button>
  </div>
);

const NewConversationButton: FC = () => {
  const aui = useAui();
  return (
    <button
      type="button"
      className="flex w-full items-center gap-2 rounded-xl border border-[#d9adb9] bg-white px-3 py-2.5 text-sm font-semibold text-[#6f1d34] shadow-sm transition-colors hover:bg-[#fff7f9] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
      onClick={() => {
        window.sessionStorage.removeItem("obarito-conversation-id");
        void aui.threads.switchToNewThread();
      }}
    >
      <PlusIcon className="size-4" aria-hidden="true" />
      New conversation
    </button>
  );
};

export const Assistant = () => {
  const runtime = useLocalRuntime(obaritoAdapter);
  const [presentation, setPresentation] = useState<Presentation>(() => {
    if (typeof window === "undefined") return "simple";
    const saved = window.localStorage.getItem("obarito-presentation");
    return saved === "conversation" ? "conversation" : "simple";
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [accountName, setAccountName] = useState("Guest");
  const [assistantName, setAssistantName] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem("obarito-assistant-name")?.trim() ?? "";
  });

  const loadHistory = async (search = historySearch) => {
    const response = await fetch(
      `/api/conversations${search ? `?search=${encodeURIComponent(search)}` : ""}`,
    );
    if (!response.ok) return;
    const body = (await response.json()) as {
      conversations?: ConversationSummary[];
    };
    setHistory(body.conversations ?? []);
  };

  const loadAccount = async () => {
    const response = await fetch("/api/chat");
    if (!response.ok) return;
    const body = (await response.json()) as {
      user?: { name?: unknown; obaritoKind?: unknown } | null;
    };
    if (body.user && typeof body.user.name === "string") {
      setAccountName(
        body.user.obaritoKind === "guest"
          ? `${body.user.name} · Guest`
          : body.user.name,
      );
    }
  };

  const changePresentation = (value: Presentation) => {
    setPresentation(value);
    window.localStorage.setItem("obarito-presentation", value);
    if (value === "conversation") {
      void loadHistory();
    }
    void loadAccount();
  };

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {presentation === "simple" ? (
        <main className="relative h-dvh overflow-hidden bg-[#fff9fb] text-[#3d1824]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(238,176,195,0.38),transparent_28rem)]" />
          <header className="relative z-10 flex h-16 items-center justify-between px-4 sm:px-7">
            <div className="flex items-center gap-3">
              <div
                className="flex size-9 items-center justify-center rounded-full bg-[#7d1f3b] text-sm font-semibold text-white"
                aria-label="OBARITO"
              >
                O
              </div>
              <div>
                <p className="text-sm font-semibold tracking-[0.16em] text-[#5c1a2d]">
                  OBARITO
                </p>
                <p className="text-xs text-[#9a6574]">Intelligence</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <VoiceControl />
              <button
                type="button"
                className="flex size-9 items-center justify-center rounded-full border border-[#d9adb9] bg-white/80 text-xs font-semibold text-[#7d1f3b]"
                aria-label="Assistant settings"
                title="Assistant settings"
                onClick={() => {
                  const name = window.prompt(
                    "Choose a personal name for your assistant",
                    assistantName,
                  );
                  if (name === null) return;
                  const trimmed = name.trim().slice(0, 32);
                  setAssistantName(trimmed);
                  if (trimmed) {
                    window.localStorage.setItem(
                      "obarito-assistant-name",
                      trimmed,
                    );
                  } else {
                    window.localStorage.removeItem("obarito-assistant-name");
                  }
                }}
              >
                Settings
              </button>
              <button
                type="button"
                className="hidden rounded-full border border-[#d9adb9] bg-white/80 px-3 py-1.5 text-sm text-[#6f4350] sm:block"
                onClick={() => void loadAccount()}
              >
                {accountName}
              </button>
              <PresentationSwitch
                value={presentation}
                onChange={changePresentation}
              />
            </div>
          </header>
          <div className="relative h-[calc(100dvh-4rem)] px-3 pb-3 sm:px-6 sm:pb-6">
            <Thread assistantName={assistantName} />
            <FooterActions />
          </div>
        </main>
      ) : (
        <main className="h-dvh overflow-hidden bg-[#fffafb] text-[#3d1824]">
          <header className="flex h-16 items-center justify-between border-b border-[#ead8dd] px-3 sm:px-5">
            <div className="flex items-center gap-2">
              <VoiceControl />
              <button
                type="button"
                className="hidden size-9 items-center justify-center rounded-full border border-[#d9adb9] bg-white text-xs font-semibold text-[#7d1f3b] sm:flex"
                aria-label="Assistant settings"
                title="Assistant settings"
                onClick={() => {
                  const name = window.prompt(
                    "Choose a personal name for your assistant",
                    assistantName,
                  );
                  if (name === null) return;
                  const trimmed = name.trim().slice(0, 32);
                  setAssistantName(trimmed);
                  if (trimmed) {
                    window.localStorage.setItem(
                      "obarito-assistant-name",
                      trimmed,
                    );
                  } else {
                    window.localStorage.removeItem("obarito-assistant-name");
                  }
                }}
              >
                Set
              </button>
              <button
                type="button"
                className="flex size-9 items-center justify-center rounded-lg text-[#7d1f3b] hover:bg-[#f8edf0] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none lg:hidden"
                aria-label={
                  sidebarOpen
                    ? "Close conversation sidebar"
                    : "Open conversation sidebar"
                }
                aria-expanded={sidebarOpen}
                onClick={() => setSidebarOpen((open) => !open)}
              >
                <PanelLeftIcon className="size-5" />
              </button>
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-full bg-[#7d1f3b] text-xs font-semibold text-white">
                  O
                </div>
                <p className="text-sm font-semibold tracking-[0.12em] text-[#5c1a2d]">
                  OBARITO
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="hidden rounded-full border border-[#d9adb9] bg-white px-3 py-1.5 text-sm text-[#6f4350] sm:block"
                onClick={() => void loadAccount()}
              >
                {accountName}
              </button>
              <PresentationSwitch
                value={presentation}
                onChange={changePresentation}
              />
            </div>
          </header>
          <div className="relative flex h-[calc(100dvh-4rem)]">
            <aside
              className={`absolute inset-y-0 left-0 z-20 w-72 border-r border-[#ead8dd] bg-[#fffafb] p-3 transition-transform duration-200 lg:relative lg:z-0 lg:translate-x-0 ${
                sidebarOpen ? "translate-x-0" : "-translate-x-full"
              }`}
            >
              <NewConversationButton />
              <ConversationHistory
                items={history}
                search={historySearch}
                onSearch={setHistorySearch}
                onReload={() => void loadHistory(historySearch)}
              />
            </aside>
            {sidebarOpen && (
              <button
                type="button"
                className="absolute inset-0 z-10 bg-[#4b1727]/20 lg:hidden"
                aria-label="Close conversation sidebar"
                onClick={() => setSidebarOpen(false)}
              />
            )}
            <div className="min-w-0 flex-1 px-2 sm:px-4">
              <Thread assistantName={assistantName} />
            </div>
          </div>
        </main>
      )}
    </AssistantRuntimeProvider>
  );
};
