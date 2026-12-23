"use client";

import {
  AssistantRuntimeProvider,
  type ChatModelAdapter,
  type RemoteThreadListAdapter,
  type ThreadHistoryAdapter,
  type ThreadMessage,
  SimpleTextAttachmentAdapter,
  useAui,
  useAuiState,
  useLocalRuntime,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import {
  conversationIdentityScope,
  conversationStoreKey,
  createConversationChatPayload,
  fetchConversationHistory,
  readConversationIdentity,
  readConversationSummaries,
  readConversationStream,
  type ConversationIdentityScope,
  type ConversationSummary,
} from "@/lib/conversation-engine";
import { sanitizeConversationMessages } from "@/lib/conversation-context";
import { useEffect, useMemo, useState, type FC } from "react";
import { MicIcon, PlusIcon, PanelLeftIcon, SettingsIcon } from "lucide-react";

const apiUrl = (path: string) => {
  return path;
};

const toMessages = (messages: readonly ThreadMessage[]) =>
  sanitizeConversationMessages(
    messages
      .slice(-200)
      .filter((message) => message.role !== "system")
      .filter((message) => {
        if (message.role !== "assistant") return true;
        const status = (
          message as unknown as {
            status?: { type?: string };
          }
        ).status?.type;
        return status !== "failed" && status !== "cancelled";
      })
      .flatMap((message) => {
        const messageText = message.content
          .map((part) => (part.type === "text" ? part.text : ""))
          .join("")
          .replace(/OBARITO Intelligence unavailable[^\n]*(?:\n|$)/gi, "")
          .trim();
        const attachmentText =
          "attachments" in message
            ? (message.attachments ?? [])
                .flatMap((attachment) =>
                  attachment.content
                    .filter((part) => part.type === "text")
                    .map((part) => part.text),
                )
                .join("\n")
            : "";
        if (
          message.role === "assistant" &&
          (!messageText || /^(?:error|failed|cancelled)$/i.test(messageText))
        ) {
          return [];
        }
        const content = [messageText, attachmentText]
          .filter(Boolean)
          .join("\n");
        if (!content.trim()) return [];
        return [{ role: message.role as "user" | "assistant", content }];
      }),
  );

const formatKnowledgeResults = (body: unknown) => {
  const record = body as {
    items?: Array<Record<string, unknown>>;
  };
  const items = Array.isArray(record.items) ? record.items : [];
  if (items.length === 0) {
    return "No public knowledge matches were returned.";
  }
  return [
    "### Public knowledge",
    ...items.slice(0, 10).map((item, index) => {
      const title =
        typeof item.title === "string"
          ? item.title
          : typeof item.label === "string"
            ? item.label
            : `Result ${index + 1}`;
      const snippet =
        typeof item.snippet === "string"
          ? item.snippet
          : typeof item.summary === "string"
            ? item.summary
            : "";
      const source =
        typeof item.sourceId === "string" ? `Source: ${item.sourceId}` : "";
      return `- **${title}**${snippet ? ` — ${snippet}` : ""}${source ? `\n  ${source}` : ""}`;
    }),
  ].join("\n");
};

const formatEconomy = (body: unknown) => {
  const record = body as { columns?: unknown[]; rows?: unknown[][] };
  if (!Array.isArray(record.columns) || !Array.isArray(record.rows)) {
    return "Knowledge Economy data is currently unavailable.";
  }
  if (record.rows.length === 0) {
    return "### Knowledge Economy\nNo verified utilization or allocations are available yet.";
  }
  const columns = record.columns.map(String);
  const rows = record.rows.map((row) => row.map(String));
  return [
    "### Knowledge Economy",
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");
};

const formatWorkspace = (body: unknown) => {
  const record = body as { items?: unknown[]; projects?: unknown[] };
  const items = Array.isArray(record.items)
    ? record.items
    : Array.isArray(record.projects)
      ? record.projects
      : [];
  if (items.length === 0) {
    return "No private workspace records are available for this account.";
  }
  return [
    "### Workspace",
    ...items.slice(0, 20).map((item, index) => {
      const project = item as Record<string, unknown>;
      const name =
        typeof project.name === "string"
          ? project.name
          : typeof project.title === "string"
            ? project.title
            : `Workspace ${index + 1}`;
      return `- ${name}`;
    }),
  ].join("\n");
};

const obaritoAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal, unstable_threadId: conversationId }) {
    const recentUser = messages
      .filter((message) => message.role === "user")
      .at(-1);
    const recentText =
      recentUser?.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("") ?? "";
    const nameMatch = recentText.match(
      /\b(?:call yourself|your name is|assistant name is|change your name to)\s+([A-Za-z][A-Za-z0-9 -]{0,31})[.!?]*$/i,
    );
    if (nameMatch) {
      const nextName = nameMatch[1].trim();
      window.localStorage.setItem("obarito-assistant-name", nextName);
      window.dispatchEvent(
        new CustomEvent("obarito-assistant-name-changed", {
          detail: nextName,
        }),
      );
    }
    if (
      /^(?:find|search|discover)\b.*\b(?:knowledge|information|sources?)\b/i.test(
        recentText,
      )
    ) {
      const query = recentText
        .replace(/^(?:please\s+)?(?:find|search|discover)\b/i, "")
        .replace(
          /^(?:for|about|the)?\s*(?:knowledge|information|sources?)\s*/i,
          "",
        )
        .trim();
      try {
        const result = await fetch(apiUrl("/api/platform/search"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            query: query || recentText,
            scope: "public",
            languages: [navigator.language || "en"],
            limit: 10,
            cursor: null,
          }),
        });
        const body = await result.json();
        yield {
          content: [
            {
              type: "text",
              text: result.ok
                ? formatKnowledgeResults(body)
                : "Public knowledge is unavailable. No private information was used.",
            },
          ],
        };
        return;
      } catch {
        yield {
          content: [
            {
              type: "text",
              text: "Public knowledge is unavailable right now.",
            },
          ],
        };
        return;
      }
    }
    if (
      /\b(?:knowledge economy|my earnings|eligible balance|contributions? used|how is my knowledge being used)\b/i.test(
        recentText,
      )
    ) {
      try {
        const result = await fetch(apiUrl("/api/platform/economy"));
        const body = await result.json();
        yield {
          content: [
            {
              type: "text",
              text: result.ok
                ? formatEconomy(body)
                : "Knowledge Economy information requires an authenticated account or is unavailable.",
            },
          ],
        };
        return;
      } catch {
        yield {
          content: [
            {
              type: "text",
              text: "Knowledge Economy information is unavailable.",
            },
          ],
        };
        return;
      }
    }
    if (
      /\b(?:show (?:my )?(?:saved context|memory|memories|preferences|workspace)|what do you remember|create a private workspace)\b/i.test(
        recentText,
      )
    ) {
      const workspaceRequest = /\bworkspace\b/i.test(recentText);
      try {
        const result = await fetch(
          apiUrl(
            workspaceRequest
              ? "/api/platform/workspace/projects"
              : "/api/platform/me",
          ),
        );
        const body = await result.json();
        yield {
          content: [
            {
              type: "text",
              text: result.ok
                ? workspaceRequest
                  ? formatWorkspace(body)
                  : "### Personal Intelligence\nVerified account and personal context information is available in Settings."
                : "This personal information requires an authenticated account.",
            },
          ],
        };
        return;
      } catch {
        yield {
          content: [
            {
              type: "text",
              text: "Personal context is unavailable right now.",
            },
          ],
        };
        return;
      }
    }
    if (
      /^(?:i want to contribute|contribute this|publish this)\b/i.test(
        recentText,
      )
    ) {
      yield {
        content: [
          {
            type: "text",
            text: "### Review contribution\nNo private memory or conversation has been published. Paste or attach the specific information you want to contribute. Public submission requires your review and explicit consent.",
          },
        ],
      };
      return;
    }
    const languageMatch = recentText.match(
      /\b(?:speak|respond|answer)\s+(?:to\s+me\s+)?in\s+(bengali|english|spanish|french|arabic)\b/i,
    );
    if (languageMatch) {
      const languageMap: Record<string, string> = {
        bengali: "bn",
        english: "en",
        spanish: "es",
        french: "fr",
        arabic: "ar",
      };
      const language = languageMap[languageMatch[1].toLowerCase()];
      window.localStorage.setItem("obarito-language", language);
      document.documentElement.lang = language;
      document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
      yield {
        content: [
          {
            type: "text",
            text: `Interface language preference set to ${languageMatch[1]}.`,
          },
        ],
      };
      return;
    }
    const assistantName =
      window.localStorage.getItem("obarito-assistant-name")?.trim() ?? "";
    const identityMessage = {
      role: "system" as const,
      content: `OBARITO is the platform name. ${
        assistantName
          ? `Your personal assistant name is ${assistantName}.`
          : "Use OBARITO as the assistant identity."
      } Never confuse the user's own name with the assistant's name.`,
    };
    const response = await fetch(apiUrl("/api/chat"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        createConversationChatPayload(
          [identityMessage, ...toMessages(messages)],
          conversationId,
          recentUser?.id,
        ),
      ),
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

    for await (const content of readConversationStream(
      response.body,
      abortSignal,
    )) {
      yield { content };
    }
  },
};

const useObaritoThreadRuntime = () =>
  useLocalRuntime(obaritoAdapter, {
    adapters: {
      attachments: new SimpleTextAttachmentAdapter(),
    },
  });

const conversationApi = async <T,>(
  path: string,
  init?: RequestInit,
): Promise<T> => {
  const response = await fetch(apiUrl(path), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path}: ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
};

const useConversationHistory = () => {
  const aui = useAui();
  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      async load() {
        const { remoteId } = aui.threadListItem.getState();
        if (!remoteId) return { messages: [] };
        const messages = await fetchConversationHistory(remoteId, (path) =>
          conversationApi(path),
        );
        return {
          messages,
          headId: messages.at(-1)?.message.id ?? null,
        };
      },
      async append() {
        // The chat endpoint persists server messages and owns retry semantics.
      },
      async update() {
        // The chat endpoint updates the canonical server message idempotently.
      },
    }),
    [aui],
  );
  return useMemo(() => ({ history }), [history]);
};

const createConversationThreadListAdapter = (
  scope: ConversationIdentityScope,
): RemoteThreadListAdapter => ({
  storeKey: conversationStoreKey(scope),
  async list() {
    const body = await conversationApi<unknown>("/api/conversations");
    return {
      threads: readConversationSummaries(body).map((item) => ({
        remoteId: item.conversationId,
        status: "regular",
        title: item.title,
      })),
    };
  },
  async initialize() {
    const body = await conversationApi<unknown>("/api/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "New conversation" }),
    });
    const remoteId = readConversationIdentity(body);
    if (!remoteId) {
      throw new Error("The conversation service did not return an identity.");
    }
    return { remoteId };
  },
  async fetch(remoteId) {
    const body = await conversationApi<unknown>(
      `/api/conversations?search=${encodeURIComponent(remoteId)}`,
    );
    const item = readConversationSummaries(body).find(
      (candidate) => candidate.conversationId === remoteId,
    );
    if (!item) throw new Error(`Conversation ${remoteId} was not found.`);
    return {
      remoteId,
      status: "regular",
      title: item.title,
    };
  },
  async rename(remoteId, title) {
    await conversationApi("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ conversationId: remoteId, title }),
    });
  },
  async archive() {
    throw new Error("Conversation archiving is not supported.");
  },
  async delete(remoteId) {
    await conversationApi("/api/conversations", {
      method: "DELETE",
      body: JSON.stringify({ arg: { conversationId: remoteId } }),
    });
  },
  async generateTitle() {
    return new ReadableStream({ start: (controller) => controller.close() });
  },
  unstable_useAdapters: useConversationHistory,
});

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
      title={`${status} — browser speech fallback; LiveKit unavailable`}
      onClick={() => void toggle()}
    >
      <MicIcon className={`size-4 ${active ? "animate-pulse" : ""}`} />
    </button>
  );
};

const LivingServicesPanel: FC<{
  open: boolean;
  tab: "Knowledge" | "Economy" | "Personal" | "Workspace";
  accountName: string;
  onClose: () => void;
}> = ({ open, tab, accountName, onClose }) => {
  const [activeTab, setActiveTab] = useState<typeof tab>(tab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<unknown>(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<unknown>(null);
  const [contributionTitle, setContributionTitle] = useState("");
  const [contributionText, setContributionText] = useState("");
  const [publicationConsent, setPublicationConsent] = useState(false);
  const [submission, setSubmission] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        let path = "";
        if (activeTab === "Economy") path = "/api/platform/economy";
        if (activeTab === "Personal") path = "/api/platform/me";
        if (activeTab === "Workspace")
          path = "/api/platform/workspace/projects";
        if (!path) {
          setLoading(false);
          return;
        }
        const response = await fetch(apiUrl(path));
        const body = await response.json();
        if (!cancelled) {
          if (!response.ok) {
            setError(
              typeof body.code === "string"
                ? body.code
                : `Request failed (${response.status})`,
            );
          } else {
            setData(body);
          }
        }
      } catch {
        if (!cancelled) setError("The service is unavailable.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab]);

  if (!open) return null;

  const runSearch = async () => {
    if (!search.trim()) return;
    setLoading(true);
    setError("");
    setSearchResults(null);
    try {
      const response = await fetch(apiUrl("/api/platform/search"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          query: search.trim(),
          scope: "public",
          languages: [navigator.language?.slice(0, 35) || "en"],
          limit: 10,
          cursor: null,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(
          typeof body.code === "string"
            ? body.code
            : `Search failed (${response.status})`,
        );
      } else {
        setSearchResults(body);
      }
    } catch {
      setError("Knowledge search is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const submitContribution = async () => {
    if (!publicationConsent) {
      setSubmission("Publication consent is required.");
      return;
    }
    if (!contributionTitle.trim() || !contributionText.trim()) {
      setSubmission("Title and information are required.");
      return;
    }
    setLoading(true);
    setSubmission("");
    try {
      const entityResponse = await fetch(apiUrl("/api/knowledge/entities"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          kind: "service",
          label: contributionTitle.trim(),
          aliases: [],
        }),
      });
      const entity = await entityResponse.json();
      if (!entityResponse.ok) {
        setSubmission(
          typeof entity.code === "string"
            ? entity.code
            : "Knowledge publication is unavailable.",
        );
        return;
      }
      const entityId = typeof entity.id === "string" ? entity.id : undefined;
      if (!entityId) {
        setSubmission("The knowledge service returned an invalid response.");
        return;
      }
      const etag = entityResponse.headers.get("etag") ?? '"1"';
      const intakeResponse = await fetch(apiUrl("/api/knowledge/intake/text"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
          "if-match": etag,
        },
        body: JSON.stringify({
          entityId,
          language: navigator.language?.slice(0, 35) || "en",
          predicate: "Contributed by the OBARITO account",
          value: contributionText.trim(),
          attribution: "Contributed through OBARITO",
          rights: {
            commercialize: false,
            train: false,
            publicAuthorized: true,
          },
        }),
      });
      const intake = await intakeResponse.json();
      if (!intakeResponse.ok) {
        setSubmission(
          typeof intake.code === "string"
            ? intake.code
            : "Knowledge intake is unavailable.",
        );
        return;
      }
      setSubmission(
        "Submission received. Public publication requires the existing review and approval workflow.",
      );
      setContributionText("");
      setPublicationConsent(false);
    } catch {
      setSubmission("Knowledge submission is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const tabs = ["Knowledge", "Economy", "Personal", "Workspace"] as const;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#35101d]/20 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${activeTab} services`}
    >
      <button
        type="button"
        className="absolute inset-0"
        aria-label="Close services"
        onClick={onClose}
      />
      <div className="relative flex max-h-[86dvh] w-full max-w-5xl overflow-hidden rounded-t-3xl border border-[#ead8dd] bg-white shadow-xl sm:h-[680px] sm:rounded-3xl">
        <aside className="hidden w-52 border-r border-[#ead8dd] bg-[#fffafb] p-3 sm:block">
          <p className="px-3 py-2 text-sm font-semibold text-[#5c1a2d]">
            OBARITO Services
          </p>
          <nav className="mt-2 space-y-1" aria-label="OBARITO services">
            {tabs.map((item) => (
              <button
                key={item}
                type="button"
                className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                  activeTab === item
                    ? "bg-[#f7edf0] font-semibold text-[#7d1f3b]"
                    : "text-[#71545e] hover:bg-[#fff5f7]"
                }`}
                onClick={() => setActiveTab(item)}
              >
                {item}
              </button>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-7">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#3d1824]">
              {activeTab}
            </h2>
            <button
              type="button"
              className="rounded-lg border border-[#ead8dd] px-3 py-1.5 text-sm"
              onClick={onClose}
            >
              Close
            </button>
          </div>
          {loading && (
            <p className="text-sm text-[#8d6874]" role="status">
              Loading…
            </p>
          )}
          {error && (
            <p className="rounded-xl border border-[#e7c1cb] bg-[#fff7f9] px-3 py-2 text-sm text-[#7d1f3b]">
              {error}
            </p>
          )}
          {activeTab === "Knowledge" && (
            <div className="space-y-6">
              <div className="hidden sm:block">
                <label className="mb-2 block text-sm font-medium">
                  Search public knowledge
                </label>
                <div className="flex gap-2">
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void runSearch();
                    }}
                    className="min-w-0 flex-1 rounded-xl border border-[#d9adb9] px-3 py-2.5"
                    placeholder="Search in English or your language"
                  />
                  <button
                    type="button"
                    className="rounded-xl bg-[#7d1f3b] px-4 py-2 text-sm font-semibold text-white"
                    onClick={() => void runSearch()}
                  >
                    Search
                  </button>
                </div>
                {searchResults !== null &&
                  (() => {
                    const result = searchResults as {
                      items?: unknown[];
                    };
                    const items = Array.isArray(result.items)
                      ? result.items
                      : [];
                    if (items.length === 0) {
                      return (
                        <p className="mt-3 rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3 text-sm text-[#71545e]">
                          No public knowledge matches were returned.
                        </p>
                      );
                    }
                    return (
                      <div className="mt-3 space-y-2">
                        {items.map((item, index) => (
                          <div
                            key={index}
                            className="rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3"
                          >
                            <pre className="text-xs whitespace-pre-wrap">
                              {JSON.stringify(item, null, 2)}
                            </pre>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
              </div>
              <div className="border-t border-[#ead8dd] pt-5">
                <h3 className="text-sm font-semibold">Contribute knowledge</h3>
                {accountName.startsWith("Guest") && (
                  <p className="mt-2 text-xs text-[#8d6874]">
                    Sign-in is required for contributor attribution. You can
                    still search public knowledge as a guest.
                  </p>
                )}
                <div className="mt-3 grid gap-3">
                  <input
                    value={contributionTitle}
                    onChange={(event) =>
                      setContributionTitle(event.target.value)
                    }
                    className="rounded-xl border border-[#d9adb9] px-3 py-2.5"
                    placeholder="Knowledge title"
                  />
                  <textarea
                    value={contributionText}
                    onChange={(event) =>
                      setContributionText(event.target.value)
                    }
                    className="min-h-32 resize-y rounded-xl border border-[#d9adb9] px-3 py-2.5"
                    placeholder="Information to submit"
                  />
                  <label className="flex items-start gap-2 text-sm text-[#71545e]">
                    <input
                      type="checkbox"
                      checked={publicationConsent}
                      onChange={(event) =>
                        setPublicationConsent(event.target.checked)
                      }
                    />
                    I consent to submission for public review and publication.
                  </label>
                  <button
                    type="button"
                    className="justify-self-start rounded-xl border border-[#d9adb9] px-3 py-2 text-sm font-semibold text-[#7d1f3b]"
                    onClick={() => void submitContribution()}
                  >
                    Submit for review
                  </button>
                  {submission && (
                    <p className="text-sm text-[#71545e]" role="status">
                      {submission}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
          {activeTab === "Economy" && (
            <div>
              {data !== null ? (
                (() => {
                  const economy = data as {
                    columns?: unknown[];
                    rows?: unknown[][];
                  };
                  if (
                    Array.isArray(economy.columns) &&
                    Array.isArray(economy.rows)
                  ) {
                    return (
                      <div className="overflow-auto rounded-xl border border-[#ead8dd]">
                        <table className="w-full border-collapse text-sm">
                          <thead className="bg-[#fffafb]">
                            <tr>
                              {economy.columns.map((column, index) => (
                                <th
                                  key={index}
                                  className="border-b border-[#ead8dd] px-3 py-2 text-left"
                                >
                                  {String(column)}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {economy.rows.map((row, rowIndex) => (
                              <tr key={rowIndex}>
                                {row.map((cell, cellIndex) => (
                                  <td
                                    key={cellIndex}
                                    className="border-b border-[#f1e6e9] px-3 py-2"
                                  >
                                    {String(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  }
                  return (
                    <pre className="max-h-[520px] overflow-auto rounded-xl border border-[#ead8dd] bg-[#fffafb] p-4 text-sm whitespace-pre-wrap">
                      {JSON.stringify(data, null, 2)}
                    </pre>
                  );
                })()
              ) : (
                <p className="text-sm text-[#71545e]">
                  Economic records are available only from the authenticated
                  Platform account.
                </p>
              )}
            </div>
          )}
          {(activeTab === "Personal" || activeTab === "Workspace") && (
            <pre className="max-h-[520px] overflow-auto rounded-xl border border-[#ead8dd] bg-[#fffafb] p-4 text-sm whitespace-pre-wrap">
              {data === null
                ? "No verified data was returned."
                : JSON.stringify(data, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

const FooterActions: FC<{
  presentation: Presentation;
  onPresentationChange: (value: Presentation) => void;
}> = ({ presentation, onPresentationChange }) => {
  const [active, setActive] = useState<string | null>(null);
  const origin =
    typeof window === "undefined"
      ? "https://obarito.tech"
      : window.location.origin;
  const content: Record<
    string,
    { title: string; body: string; link?: string; linkLabel?: string }
  > = {
    About: {
      title: "About OBARITO",
      body: "OBARITO is a universal intelligent interface for text, voice and structured digital activities, combining personal intelligence and public knowledge.",
      link: "https://briefing.redfortops.com/",
      linkLabel: "Open the OBARITO briefing",
    },
    Contact: {
      title: "Contact",
      body: "Use the established OBARITO contact page for support and business inquiries.",
      link: "https://redfortops.com/contact",
      linkLabel: "Open contact",
    },
    Feedback: {
      title: "Feedback",
      body: "Submit feedback through the existing OBARITO feedback page. No feedback submission is simulated in this preview.",
      link: `${origin}/obarito/feedback.html`,
      linkLabel: "Open feedback form",
    },
    Report: {
      title: "Report",
      body: "Use the existing OBARITO report page to submit a real issue or concern.",
      link: `${origin}/obarito/report.html`,
      linkLabel: "Open report form",
    },
    Privacy: {
      title: "Privacy",
      body: "Guest preferences are stored locally in this browser. Account and personal data remain protected by the existing OBARITO Platform.",
      link: `${origin}/obarito/privacy.html`,
      linkLabel: "Open privacy",
    },
    Terms: {
      title: "Terms",
      body: "Open the established OBARITO terms for the authoritative conditions.",
      link: `${origin}/obarito/terms.html`,
      linkLabel: "Open terms",
    },
    "What's New": {
      title: "What's New",
      body: "Released: Experience-next is now the primary interface at /, with guest access, real text chat, session routing, Knowledge, Economy, voice controls and account settings.\n\nCompatibility: legacy /preview-next links continue to redirect to their root equivalents.\n\nExperimental: browser voice fallback and structured result rendering.\n\nPlanned: LiveKit voice, wake-word enrollment and expanded account workflows.",
    },
  };
  return (
    <>
      <footer className="absolute bottom-1 left-1/2 z-10 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap justify-center gap-1 rounded-2xl border border-[#ead8dd] bg-white/90 px-2 py-1 text-xs text-[#7d5260] shadow-sm">
        {Object.keys(content).map((label) => (
          <button
            key={label}
            type="button"
            className="rounded-full px-2 py-1 hover:bg-[#f7edf0] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
            onClick={() => setActive(label)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="rounded-full border border-[#d9adb9] px-2 py-1 font-semibold text-[#7d1f3b]"
          onClick={() =>
            onPresentationChange(
              presentation === "simple" ? "conversation" : "simple",
            )
          }
        >
          {presentation === "simple" ? "Expand" : "Simple"}
        </button>
        <button
          type="button"
          className="rounded-full border border-[#d9adb9] px-2 py-1 font-semibold text-[#7d1f3b]"
          onClick={() => {
            const control = document.querySelector<HTMLButtonElement>(
              '[aria-label="Start voice input"], [aria-label="Stop voice input"]',
            );
            control?.click();
          }}
        >
          Voice
        </button>
      </footer>
      {active && (
        <div
          className="fixed bottom-16 left-1/2 z-40 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-2xl border border-[#ead8dd] bg-white p-5 shadow-xl"
          role="dialog"
          aria-label={content[active].title}
        >
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-base font-semibold text-[#3d1824]">
              {content[active].title}
            </h2>
            <button
              type="button"
              className="text-sm text-[#71545e]"
              onClick={() => setActive(null)}
            >
              Close
            </button>
          </div>
          <p className="mt-3 text-sm leading-6 whitespace-pre-line text-[#71545e]">
            {content[active].body}
          </p>
          {content[active].link && (
            <a
              href={content[active].link}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex rounded-lg bg-[#7d1f3b] px-3 py-2 text-sm font-semibold text-white"
            >
              {content[active].linkLabel}
            </a>
          )}
        </div>
      )}
    </>
  );
};

const SettingsPanel: FC<{
  open: boolean;
  assistantName: string;
  accountName: string;
  onAssistantNameChange: (value: string) => void;
  onClose: () => void;
}> = ({ open, assistantName, accountName, onAssistantNameChange, onClose }) => {
  const [section, setSection] = useState("General");
  const [language, setLanguage] = useState(() =>
    typeof window === "undefined"
      ? "en"
      : (window.localStorage.getItem("obarito-language") ?? navigator.language),
  );
  const [appearance, setAppearance] = useState(() =>
    typeof window === "undefined"
      ? "light"
      : (window.localStorage.getItem("obarito-appearance") ?? "light"),
  );
  const [autoPlayback, setAutoPlayback] = useState(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem("obarito-auto-playback") === "true",
  );
  const [wakeEnabled, setWakeEnabled] = useState(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem("obarito-wake-enabled") === "true",
  );
  const [wakeName, setWakeName] = useState(() =>
    typeof window === "undefined"
      ? ""
      : (window.localStorage.getItem("obarito-wake-name") ?? assistantName),
  );
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir =
      language.startsWith("ar") || language.startsWith("he") ? "rtl" : "ltr";
  }, [language]);
  if (!open) return null;
  const sections = [
    "General",
    "Personal Intelligence",
    "Voice",
    "Privacy and Data",
    "Account",
  ];
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#35101d]/20 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="OBARITO settings"
    >
      <button
        type="button"
        className="absolute inset-0"
        aria-label="Close settings"
        onClick={onClose}
      />
      <div className="relative flex max-h-[86dvh] w-full max-w-3xl overflow-hidden rounded-t-3xl border border-[#ead8dd] bg-white shadow-xl sm:h-[620px] sm:rounded-3xl">
        <aside className="hidden w-56 border-r border-[#ead8dd] bg-[#fffafb] p-3 sm:block">
          <p className="px-3 py-2 text-sm font-semibold text-[#5c1a2d]">
            Settings
          </p>
          <nav className="mt-2 space-y-1" aria-label="Settings sections">
            {sections.map((item) => (
              <button
                key={item}
                type="button"
                className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                  section === item
                    ? "bg-[#f7edf0] font-semibold text-[#7d1f3b]"
                    : "text-[#71545e] hover:bg-[#fff5f7]"
                }`}
                onClick={() => setSection(item)}
              >
                {item}
              </button>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-7">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#3d1824]">{section}</h2>
            <button
              type="button"
              className="rounded-lg border border-[#ead8dd] px-3 py-1.5 text-sm text-[#71545e]"
              onClick={onClose}
            >
              Close
            </button>
          </div>
          {section === "General" && (
            <div className="space-y-5">
              <label className="block">
                <span className="mb-2 block text-sm font-medium">Language</span>
                <select
                  value={language}
                  onChange={(event) => {
                    setLanguage(event.target.value);
                    window.localStorage.setItem(
                      "obarito-language",
                      event.target.value,
                    );
                  }}
                  className="w-full rounded-xl border border-[#d9adb9] px-3 py-2.5"
                >
                  {[
                    "en",
                    "bn",
                    "es",
                    "fr",
                    "de",
                    "ar",
                    "zh-Hans",
                    "zh-Hant",
                  ].map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium">
                  Appearance
                </span>
                <select
                  value={appearance}
                  onChange={(event) => {
                    setAppearance(event.target.value);
                    window.localStorage.setItem(
                      "obarito-appearance",
                      event.target.value,
                    );
                  }}
                  className="w-full rounded-xl border border-[#d9adb9] px-3 py-2.5"
                >
                  <option value="light">Light</option>
                  <option value="system">System</option>
                </select>
              </label>
            </div>
          )}
          {section === "Personal Intelligence" && (
            <label className="block">
              <span className="mb-2 block text-sm font-medium">
                Personal assistant name
              </span>
              <input
                value={assistantName}
                onChange={(event) => onAssistantNameChange(event.target.value)}
                placeholder="OBARITO"
                maxLength={32}
                className="w-full rounded-xl border border-[#d9adb9] px-3 py-2.5"
              />
              <span className="mt-2 block text-xs text-[#8d6874]">
                This is the assistant's name, not your account name.
              </span>
            </label>
          )}
          {section === "Voice" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#ead8dd] p-4 text-sm text-[#71545e]">
                <strong className="block text-[#3d1824]">
                  LiveKit voice transport
                </strong>
                <p className="mt-1 text-xs text-[#8d6874]">
                  Not connected in this preview. The reference repository does
                  not expose a verified LiveKit transport contract. Manual
                  browser speech remains an optional fallback only.
                </p>
              </div>
              <label className="flex items-center justify-between gap-4 rounded-xl border border-[#ead8dd] p-4">
                <span>
                  <span className="block text-sm font-medium">
                    Automatic playback
                  </span>
                  <span className="block text-xs text-[#8d6874]">
                    Not operational until the voice service is connected.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={autoPlayback}
                  onChange={(event) => {
                    setAutoPlayback(event.target.checked);
                    window.localStorage.setItem(
                      "obarito-auto-playback",
                      String(event.target.checked),
                    );
                  }}
                  disabled
                />
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium">
                  Wake name preference
                </span>
                <input
                  value={wakeName}
                  onChange={(event) => setWakeName(event.target.value)}
                  onBlur={() => {
                    const name = wakeName.trim().slice(0, 32);
                    setWakeName(name);
                    if (name) {
                      window.localStorage.setItem("obarito-wake-name", name);
                    } else {
                      window.localStorage.removeItem("obarito-wake-name");
                    }
                  }}
                  className="w-full rounded-xl border border-[#d9adb9] px-3 py-2.5"
                  placeholder={assistantName || "OBARITO"}
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-xl border border-[#ead8dd] p-4">
                <span>
                  <span className="block text-sm font-medium">
                    Wake-name activation
                  </span>
                  <span className="block text-xs text-[#8d6874]">
                    Preference only. Recognition is not operational.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={wakeEnabled}
                  onChange={(event) => {
                    setWakeEnabled(event.target.checked);
                    window.localStorage.setItem(
                      "obarito-wake-enabled",
                      String(event.target.checked),
                    );
                  }}
                />
              </label>
            </div>
          )}
          {section === "Privacy and Data" && (
            <div className="space-y-3 text-sm text-[#71545e]">
              <p>
                Guest preferences are stored only in this browser. Account data
                is managed by the authorized OBARITO Platform.
              </p>
              <button
                type="button"
                className="rounded-xl border border-[#d9adb9] px-3 py-2"
                onClick={() => {
                  window.localStorage.removeItem("obarito-assistant-name");
                  window.localStorage.removeItem("obarito-language");
                  window.localStorage.removeItem("obarito-appearance");
                  window.localStorage.removeItem("obarito-auto-playback");
                  window.localStorage.removeItem("obarito-wake-enabled");
                  window.localStorage.removeItem("obarito-wake-name");
                  onAssistantNameChange("");
                }}
              >
                Clear local preferences
              </button>
            </div>
          )}
          {section === "Account" && (
            <div className="space-y-3">
              <p className="text-sm text-[#71545e]">
                Current account: <strong>{accountName}</strong>
              </p>
              <p className="text-xs text-[#8d6874]">
                Sign-in and sign-out use the existing OBARITO Platform session
                when available.
              </p>
              <div className="flex gap-2">
                <a
                  href="/login"
                  className="rounded-xl bg-[#7d1f3b] px-3 py-2 text-sm font-semibold text-white"
                >
                  Sign in
                </a>
                <a
                  href="/login?mode=create"
                  className="rounded-xl border border-[#d9adb9] px-3 py-2 text-sm text-[#71545e]"
                >
                  Sign up
                </a>
                {!accountName.startsWith("Guest") && (
                  <button
                    type="button"
                    className="rounded-xl border border-[#d9adb9] px-3 py-2 text-sm text-[#71545e]"
                    onClick={async () => {
                      await fetch(apiUrl("/api/account/logout"), {
                        method: "POST",
                      });
                      window.location.reload();
                    }}
                  >
                    Sign out
                  </button>
                )}
                <a
                  href="/c/new"
                  className="rounded-xl border border-[#d9adb9] px-3 py-2 text-sm text-[#71545e]"
                >
                  Account
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const ConversationHistory: FC<{
  items: ConversationSummary[];
  search: string;
  onSearch: (value: string) => void;
  onReload: () => void;
}> = ({ items, search, onSearch, onReload }) => {
  const aui = useAui();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const openConversation = async (conversationId: string) => {
    await aui.threads.switchToThread(conversationId);
  };
  const renameConversation = async (item: ConversationSummary) => {
    if (!renameTitle.trim()) return;
    await fetch(apiUrl("/api/conversations"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversationId: item.conversationId,
        title: renameTitle.trim(),
      }),
    });
    setEditingId(null);
    onReload();
  };
  const deleteConversation = async (item: ConversationSummary) => {
    await fetch(apiUrl("/api/conversations"), {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ arg: { conversationId: item.conversationId } }),
    });
    setDeletingId(null);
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
            {editingId === item.conversationId ? (
              <div className="flex w-full gap-2 p-2">
                <input
                  value={renameTitle}
                  onChange={(event) => setRenameTitle(event.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-[#d9adb9] px-2 py-1.5 text-sm"
                  aria-label="Conversation title"
                />
                <button
                  type="button"
                  className="text-xs font-semibold text-[#7d1f3b]"
                  onClick={() => void renameConversation(item)}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="text-xs text-[#8d6874]"
                  onClick={() => setEditingId(null)}
                >
                  Cancel
                </button>
              </div>
            ) : deletingId === item.conversationId ? (
              <div className="flex w-full items-center gap-2 p-2 text-xs">
                <span className="min-w-0 flex-1 text-[#71545e]">
                  Delete this conversation?
                </span>
                <button
                  type="button"
                  className="font-semibold text-[#8b1d36]"
                  onClick={() => void deleteConversation(item)}
                >
                  Delete
                </button>
                <button
                  type="button"
                  className="text-[#8d6874]"
                  onClick={() => setDeletingId(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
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
                  className="px-2 py-2 text-xs text-[#8d5c69] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-[#7d1f3b] focus:opacity-100"
                  aria-label={`Rename ${item.title ?? "conversation"}`}
                  onClick={() => {
                    setEditingId(item.conversationId);
                    setRenameTitle(item.title ?? "");
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="px-2 py-2 text-xs text-[#8d5c69] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-[#8b1d36] focus:opacity-100"
                  aria-label={`Delete ${item.title ?? "conversation"}`}
                  onClick={() => setDeletingId(item.conversationId)}
                >
                  Delete
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

const NewConversationButton: FC = () => {
  const aui = useAui();
  return (
    <button
      type="button"
      className="flex w-full items-center gap-2 rounded-xl border border-[#d9adb9] bg-white px-3 py-2.5 text-sm font-semibold text-[#6f1d34] shadow-sm transition-colors hover:bg-[#fff7f9] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
      onClick={() => {
        void aui.threads.switchToNewThread();
      }}
    >
      <PlusIcon className="size-4" aria-hidden="true" />
      New conversation
    </button>
  );
};

const ConversationRecoveryStatus: FC = () => {
  const state = useAuiState((aui) => {
    const last = aui.thread.messages.at(-1);
    const status = last?.role === "assistant" ? last.status : undefined;
    return status?.type === "incomplete" && status.reason === "cancelled"
      ? "cancelled"
      : undefined;
  });
  if (state !== "cancelled") return null;
  return (
    <p
      role="status"
      className="pointer-events-none absolute inset-x-0 bottom-24 z-10 text-center text-xs text-[#8d6874]"
    >
      Response stopped. You can send another message or retry when ready.
    </p>
  );
};

export const Assistant = () => {
  const [conversationScope, setConversationScope] =
    useState<ConversationIdentityScope>({
      kind: "guest",
      id: "pending",
    });
  const threadListAdapter = useMemo(
    () => createConversationThreadListAdapter(conversationScope),
    [conversationScope],
  );
  const runtime = useRemoteThreadListRuntime({
    adapter: threadListAdapter,
    runtimeHook: useObaritoThreadRuntime,
  });
  const [presentation, setPresentation] = useState<Presentation>(() => {
    if (typeof window === "undefined") return "simple";
    const saved = window.localStorage.getItem("obarito-presentation");
    return saved === "conversation" ? "conversation" : "simple";
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [servicesTab, setServicesTab] = useState<
    "Knowledge" | "Economy" | "Personal" | "Workspace"
  >("Knowledge");
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [accountName, setAccountName] = useState("Guest");
  const [assistantName, setAssistantName] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem("obarito-assistant-name")?.trim() ?? "";
  });

  useEffect(() => {
    const listener = (event: Event) => {
      const nextName =
        event instanceof CustomEvent && typeof event.detail === "string"
          ? event.detail
          : "";
      setAssistantName(nextName);
    };
    window.addEventListener("obarito-assistant-name-changed", listener);
    return () =>
      window.removeEventListener("obarito-assistant-name-changed", listener);
  }, []);

  const changeAssistantName = (value: string) => {
    const trimmed = value.trim().slice(0, 32);
    setAssistantName(trimmed);
    if (trimmed) {
      window.localStorage.setItem("obarito-assistant-name", trimmed);
    } else {
      window.localStorage.removeItem("obarito-assistant-name");
    }
  };

  const loadHistory = async (search = historySearch) => {
    const response = await fetch(
      apiUrl(
        `/api/conversations${search ? `?search=${encodeURIComponent(search)}` : ""}`,
      ),
    );
    if (!response.ok) return;
    const body = (await response.json()) as {
      conversations?: ConversationSummary[];
    };
    setHistory(body.conversations ?? []);
  };

  const loadAccount = async () => {
    const response = await fetch(apiUrl("/api/chat"));
    if (!response.ok) return;
    const body = (await response.json()) as {
      user?: { name?: unknown; obaritoKind?: unknown } | null;
    };
    setConversationScope(conversationIdentityScope(body.user));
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

  useEffect(() => {
    let active = true;
    void fetch(apiUrl("/api/chat")).then(async (response) => {
      if (!response.ok || !active) return;
      const body = (await response.json()) as {
        user?: { name?: unknown; obaritoKind?: unknown } | null;
      };
      if (!active) return;
      setConversationScope(conversationIdentityScope(body.user));
      if (body.user && typeof body.user.name === "string") {
        setAccountName(
          body.user.obaritoKind === "guest"
            ? `${body.user.name} · Guest`
            : body.user.name,
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (presentation !== "conversation") return;
    let active = true;
    void fetch(apiUrl("/api/conversations")).then(async (response) => {
      if (!response.ok || !active) return;
      const body = (await response.json()) as {
        conversations?: ConversationSummary[];
      };
      if (active) setHistory(body.conversations ?? []);
    });
    return () => {
      active = false;
    };
  }, [presentation]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {presentation === "simple" ? (
        <main className="relative h-dvh overflow-hidden bg-[#fff9fb] text-[#3d1824]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(238,176,195,0.38),transparent_28rem)]" />
          <header className="relative z-10 flex h-16 items-center justify-between px-4 sm:px-7">
            <div className="flex items-center gap-3">
              <img
                src={apiUrl("/obarito/logo.svg")}
                alt="OBARITO"
                className="size-9 object-contain"
              />
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                className="hidden rounded-full border border-[#d9adb9] bg-white/80 px-3 py-1.5 text-sm text-[#6f4350] sm:block"
                onClick={() => {
                  setServicesTab("Knowledge");
                  setServicesOpen(true);
                }}
              >
                Explore
              </button>
              <VoiceControl />
              <button
                type="button"
                className="hidden size-9 items-center justify-center rounded-full border border-[#d9adb9] bg-white/80 text-xs font-semibold text-[#7d1f3b] sm:flex"
                aria-label="Assistant settings"
                title="Assistant settings"
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="hidden rounded-full border border-[#d9adb9] bg-white/80 px-3 py-1.5 text-sm text-[#6f4350] sm:block"
                onClick={() => void loadAccount()}
              >
                {accountName}
              </button>
            </div>
          </header>
          <div className="relative h-[calc(100dvh-4rem)] px-3 pb-3 sm:px-6 sm:pb-6">
            <Thread assistantName={assistantName} />
            <ConversationRecoveryStatus />
            <FooterActions
              presentation={presentation}
              onPresentationChange={changePresentation}
            />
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
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon className="size-4" aria-hidden="true" />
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
                <img
                  src={apiUrl("/obarito/logo.svg")}
                  alt=""
                  className="size-8 object-contain"
                  aria-hidden="true"
                />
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
            </div>
          </header>
          <div className="relative flex h-[calc(100dvh-4rem)]">
            <aside
              className={`absolute inset-y-0 left-0 z-20 w-72 border-r border-[#ead8dd] bg-[#fffafb] p-3 transition-transform duration-200 lg:relative lg:z-0 lg:translate-x-0 ${
                sidebarOpen ? "translate-x-0" : "-translate-x-full"
              }`}
            >
              <NewConversationButton />
              <nav
                className="mt-3 grid grid-cols-2 gap-1"
                aria-label="OBARITO services"
              >
                {(
                  ["Knowledge", "Economy", "Personal", "Workspace"] as const
                ).map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="rounded-lg border border-[#ead8dd] px-2 py-2 text-xs text-[#71545e] hover:bg-[#fff5f7]"
                    onClick={() => {
                      setServicesTab(item);
                      setServicesOpen(true);
                    }}
                  >
                    {item}
                  </button>
                ))}
              </nav>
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
              <ConversationRecoveryStatus />
              <FooterActions
                presentation={presentation}
                onPresentationChange={changePresentation}
              />
            </div>
          </div>
        </main>
      )}
      <SettingsPanel
        open={settingsOpen}
        assistantName={assistantName}
        accountName={accountName}
        onAssistantNameChange={changeAssistantName}
        onClose={() => setSettingsOpen(false)}
      />
      <LivingServicesPanel
        key={servicesTab}
        open={servicesOpen}
        tab={servicesTab}
        accountName={accountName}
        onClose={() => setServicesOpen(false)}
      />
    </AssistantRuntimeProvider>
  );
};
