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
import { MessageSquareIcon, PlusIcon, PanelLeftIcon } from "lucide-react";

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

  const changePresentation = (value: Presentation) => {
    setPresentation(value);
    window.localStorage.setItem("obarito-presentation", value);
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
            <PresentationSwitch
              value={presentation}
              onChange={changePresentation}
            />
          </header>
          <div className="relative h-[calc(100dvh-4rem)] px-3 pb-3 sm:px-6 sm:pb-6">
            <Thread />
          </div>
        </main>
      ) : (
        <main className="h-dvh overflow-hidden bg-[#fffafb] text-[#3d1824]">
          <header className="flex h-16 items-center justify-between border-b border-[#ead8dd] px-3 sm:px-5">
            <div className="flex items-center gap-2">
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
            <PresentationSwitch
              value={presentation}
              onChange={changePresentation}
            />
          </header>
          <div className="relative flex h-[calc(100dvh-4rem)]">
            <aside
              className={`absolute inset-y-0 left-0 z-20 w-72 border-r border-[#ead8dd] bg-[#fffafb] p-3 transition-transform duration-200 lg:relative lg:z-0 lg:translate-x-0 ${
                sidebarOpen ? "translate-x-0" : "-translate-x-full"
              }`}
            >
              <NewConversationButton />
              <div className="mt-5">
                <p className="mb-2 px-2 text-xs font-semibold tracking-[0.14em] text-[#a47784] uppercase">
                  Today
                </p>
                <div className="flex items-center gap-2 rounded-xl bg-[#f7edf0] px-3 py-2.5 text-sm text-[#6f1d34]">
                  <MessageSquareIcon className="size-4" aria-hidden="true" />
                  Current conversation
                </div>
              </div>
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
              <Thread />
            </div>
          </div>
        </main>
      )}
    </AssistantRuntimeProvider>
  );
};
