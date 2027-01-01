"use client";

import {
  AssistantRuntimeProvider,
  type ChatModelAdapter,
  type RemoteThreadListAdapter,
  type ThreadHistoryAdapter,
  SimpleTextAttachmentAdapter,
  useAui,
  useAuiState,
  useLocalRuntime,
  useRemoteThreadListRuntime,
  useVoiceControls,
  useVoiceState,
} from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import {
  conversationIdentityScope,
  conversationStoreKey,
  createConversationChatPayload,
  fetchConversationHistory,
  isProvisionalConversationId,
  provisionalConversationId,
  readConversationLink,
  readConversationSummaries,
  readGenerationStartHeaders,
  readConversationStream,
  rememberConversationLink,
  type ConversationIdentityScope,
  type ConversationSummary,
} from "@/lib/conversation-engine";
import { serializeThreadMessages } from "@/lib/conversation-context";
import { publicChatError } from "@/lib/chat-error";
import {
  authorizedContributorAction,
  readContributorItems,
  readPreparedKnowledgeContribution,
  readPublicKnowledgeAnswer,
  readPublicKnowledgeComparison,
  readPublicKnowledgeSearch,
  requestPublicKnowledgeAnswer,
  requestPublicKnowledgeComparison,
  requestPrivateKnowledgeFileContribution,
  requestContributionCorrection,
  requestContributionWithdrawal,
  sanitizePublicStructuredData,
  type ContributorItem,
  type PreparedKnowledgeContribution,
  type PublicKnowledgeAnswer,
  type PublicKnowledgeComparison,
  type PublicKnowledgeResult,
} from "@/lib/knowledge-client";
import { publicKnowledgeSearchUrl } from "@/lib/knowledge-gateway";
import { PublicKnowledgeMap } from "@/components/public-knowledge-map";
import {
  CONTRIBUTION_DRAFT_KEY,
  readContributionDraft,
} from "@/lib/contribution-draft";
import { LiveKitVoiceAdapter } from "@/lib/livekit-voice-adapter";
import { requestLiveKitCredentials } from "@/lib/voice-credentials";
import {
  configureTaskDraftOwner,
  currentTaskDraftOwner,
  currentTaskDraftScope,
  draftOwnerFromUser,
} from "@/lib/task-draft-owner";
import {
  executeTaskDraftService,
  reconcileTaskDraftService,
} from "@/lib/task-draft-service";
import { processConversationDraftInput } from "@/lib/task-draft";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useRef,
  type FC,
} from "react";
import {
  MicIcon,
  MicOffIcon,
  PanelLeftIcon,
  PhoneOffIcon,
  PlusIcon,
  SettingsIcon,
  Volume2Icon,
} from "lucide-react";

const apiUrl = (path: string) => {
  return path;
};

const escapeKnowledgeMarkdown = (value: string) =>
  value.replace(/([\\`*_[\]<>#|])/g, "\\$1").replace(/\r?\n/g, " ");

const formatKnowledgeResults = (body: unknown) => {
  const search = readPublicKnowledgeSearch(body);
  if (!search) return "Knowledge returned an invalid public result.";
  if (search.items.length === 0) {
    return "No public knowledge matches were returned.";
  }
  return [
    "### Public knowledge",
    ...search.items.slice(0, 10).map((item) => {
      const references = item.citation.references
        .map((citation) =>
          citation.url
            ? `[${escapeKnowledgeMarkdown(citation.title)}](<${citation.url}>)`
            : `${escapeKnowledgeMarkdown(citation.title)} (${escapeKnowledgeMarkdown(citation.id)})`,
        )
        .join(", ");
      return `- **${escapeKnowledgeMarkdown(item.title)}** — ${escapeKnowledgeMarkdown(item.snippet)}${references ? `\n  Sources: ${references}` : ""}`;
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
    if (/\b(?:switch|return|go|back) to simple mode\b/i.test(recentText)) {
      window.dispatchEvent(
        new CustomEvent("obarito-presentation-request", {
          detail: "simple",
        }),
      );
      yield {
        content: [
          {
            type: "text",
            text: "Simple Mode is open. Your draft and conversation are preserved.",
          },
        ],
      };
      return;
    }
    if (
      /\b(?:open|switch to|use|show)(?: the)?(?: full)? conversation mode\b/i.test(
        recentText,
      )
    ) {
      window.dispatchEvent(
        new CustomEvent("obarito-presentation-request", {
          detail: "conversation",
        }),
      );
      yield {
        content: [{ type: "text", text: "Conversation Mode is open." }],
      };
      return;
    }
    if (
      window.localStorage.getItem("obarito-presentation") !== "conversation"
    ) {
      window.dispatchEvent(
        new CustomEvent("obarito-presentation-request", {
          detail: "conversation",
        }),
      );
    }
    try {
      const draftResult = await processConversationDraftInput(
        recentText,
        currentTaskDraftOwner(),
        recentUser?.id,
        currentTaskDraftScope(),
      );
      if (draftResult.handled && draftResult.draft) {
        let response = draftResult.message;
        if (draftResult.reconcile) {
          const reconciled = await reconcileTaskDraftService(
            draftResult.draft,
            { signal: abortSignal },
          );
          if (reconciled.state === "completed") {
            response = `The authorized service returned receipt \`${reconciled.execution?.receiptId}\`.`;
          } else if (reconciled.state === "failed") {
            response = `The service reported a failed operation. ${reconciled.execution?.error ?? "No completed receipt was returned."}`;
          } else {
            response =
              "The authoritative service still reports this request as pending. The same idempotency key is retained.";
          }
        } else if (draftResult.execute) {
          const settled = await executeTaskDraftService(draftResult.draft, {
            signal: abortSignal,
          });
          if (settled.state === "completed") {
            response = `The authorized service returned receipt \`${settled.execution?.receiptId}\`.`;
          } else if (settled.state === "failed") {
            response = `The service did not execute the request. ${settled.execution?.error ?? "No receipt was returned."} Your confirmed draft is retained; retry uses the same idempotency key.`;
          } else {
            response =
              "The authorized service accepted the request for processing. No completed receipt has been returned yet.";
          }
        }
        yield {
          content: [{ type: "text", text: response }],
        };
        return;
      }
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes("draft") ||
          error.message.includes("credential") ||
          error.message.includes("confirmation") ||
          error.message.includes("stale") ||
          error.message.includes("authorized account scope"))
      ) {
        yield {
          content: [
            {
              type: "text",
              text: `The request was not changed. ${error.message}`,
            },
          ],
        };
        return;
      }
      throw error;
    }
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
        const result = await fetch(
          apiUrl(
            publicKnowledgeSearchUrl(
              query || recentText,
              navigator.language || "en",
            ),
          ),
        );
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
    if (
      /\b(?:my contribution|contribution) (?:status|progress|review)\b/i.test(
        recentText,
      )
    ) {
      yield {
        content: [
          {
            type: "text",
            text: "### Contribution status\nOpen Knowledge → Contribute knowledge → My contributions to inspect server-reviewed pending, corrected, confirmed, withdrawn, rejected, and expired status. No private account information is inferred.",
          },
        ],
      };
      return;
    }
    if (
      /\b(?:correct|change|update|revise) (?:my )?contribution\b/i.test(
        recentText,
      )
    ) {
      yield {
        content: [
          {
            type: "text",
            text: "### Correct a contribution\nOpen Knowledge → My contributions, select an authorized contribution, and use Correct. The revision is shown for inspection and requires explicit confirmation; cancel leaves it unchanged.",
          },
        ],
      };
      return;
    }
    if (
      /\b(?:withdraw|remove|revoke) (?:my )?(?:contribution|publication)\b/i.test(
        recentText,
      )
    ) {
      yield {
        content: [
          {
            type: "text",
            text: "### Withdraw a contribution\nOpen Knowledge → My contributions, select an authorized contribution, and use Withdraw. Review the withdrawal preview and confirm or cancel. Public availability remains server-controlled.",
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
    const remoteId = conversationId;
    const conversationLink = remoteId
      ? readConversationLink(remoteId)
      : undefined;
    const canonicalConversationId =
      conversationLink?.conversationId ??
      (remoteId && !isProvisionalConversationId(remoteId)
        ? remoteId
        : undefined);
    const response = await fetch(apiUrl("/api/chat"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        createConversationChatPayload(
          [identityMessage, ...serializeThreadMessages(messages)],
          canonicalConversationId,
          recentUser?.id,
          conversationLink?.responseMessageId,
        ),
      ),
      signal: abortSignal,
    });
    if (!response.ok || !response.body) {
      let errorBody: unknown;
      try {
        errorBody = await response.json();
      } catch {}
      throw new Error(publicChatError(response.status, errorBody));
    }

    const generation = readGenerationStartHeaders(response.headers);
    if (remoteId && generation) {
      rememberConversationLink(remoteId, generation);
      const canonicalUrl = new URL(window.location.href);
      canonicalUrl.searchParams.set("conversation", generation.conversationId);
      window.history.replaceState({}, "", canonicalUrl);
    }
    try {
      for await (const content of readConversationStream(
        response.body,
        abortSignal,
      )) {
        yield { content };
      }
    } catch (error) {
      if (generation && abortSignal.aborted) {
        await fetch(apiUrl("/api/chat"), {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(generation),
        }).catch(() => {});
      }
      throw error;
    }
  },
};

const obaritoVoiceAdapter = new LiveKitVoiceAdapter({
  credentials: requestLiveKitCredentials,
});

const useObaritoThreadRuntime = () =>
  useLocalRuntime(obaritoAdapter, {
    adapters: {
      attachments: new SimpleTextAttachmentAdapter(),
      voice: obaritoVoiceAdapter,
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
        const link = readConversationLink(remoteId);
        if (isProvisionalConversationId(remoteId) && !link) {
          return { messages: [] };
        }
        const canonicalId = link?.conversationId ?? remoteId;
        const messages = await fetchConversationHistory(canonicalId, (path) =>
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
  async initialize(threadId) {
    const canonical =
      typeof window === "undefined"
        ? undefined
        : new URL(window.location.href).searchParams.get("conversation");
    if (
      typeof canonical === "string" &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(canonical)
    ) {
      return { remoteId: canonical };
    }
    return { remoteId: provisionalConversationId(scope, threadId) };
  },
  async fetch(remoteId) {
    const link = readConversationLink(remoteId);
    if (isProvisionalConversationId(remoteId) && !link) {
      return { remoteId, status: "regular" };
    }
    const canonicalId = link?.conversationId ?? remoteId;
    const body = await conversationApi<unknown>(
      `/api/conversations?search=${encodeURIComponent(canonicalId)}`,
    );
    const item = readConversationSummaries(body).find(
      (candidate) => candidate.conversationId === canonicalId,
    );
    if (!item) throw new Error(`Conversation ${canonicalId} was not found.`);
    return {
      remoteId: canonicalId,
      status: "regular",
      title: item.title,
    };
  },
  async rename(remoteId, title) {
    const link = readConversationLink(remoteId);
    if (isProvisionalConversationId(remoteId) && !link) return;
    const canonicalId = link?.conversationId ?? remoteId;
    await conversationApi("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ conversationId: canonicalId, title }),
    });
  },
  async archive() {
    throw new Error("Conversation archiving is not supported.");
  },
  async delete(remoteId) {
    const link = readConversationLink(remoteId);
    if (isProvisionalConversationId(remoteId) && !link) return;
    const canonicalId = link?.conversationId ?? remoteId;
    await conversationApi("/api/conversations", {
      method: "DELETE",
      body: JSON.stringify({ arg: { conversationId: canonicalId } }),
    });
  },
  async generateTitle() {
    return new ReadableStream({ start: (controller) => controller.close() });
  },
  unstable_useAdapters: useConversationHistory,
});

type Presentation = "simple" | "conversation";

const VoiceControl: FC<{ hideIdle?: boolean }> = ({ hideIdle = false }) => {
  const aui = useAui();
  const voice = useVoiceState();
  const { connect, disconnect, mute, unmute } = useVoiceControls();
  const textRunActive = useAuiState((state) => state.thread.isRunning);
  const clientState = useSyncExternalStore(
    obaritoVoiceAdapter.subscribe,
    obaritoVoiceAdapter.getState,
    obaritoVoiceAdapter.getState,
  );
  const [voiceTargetError, setVoiceTargetError] = useState("");
  const status = voice?.status.type;
  const isStarting = status === "starting";
  const isRunning = status === "running";
  const voiceUnavailable =
    clientState.microphone === "denied" ||
    clientState.microphone === "unavailable";
  const mode =
    voice?.mode === "speaking"
      ? voice.isMuted
        ? "Speaking, microphone muted"
        : "Speaking, microphone active"
      : voice?.isMuted
        ? "Microphone muted"
        : "Listening, microphone active";
  const readiness =
    clientState.transport === "connected"
      ? `Transport connected. ${clientState.microphone === "ready" ? "Microphone ready." : `Microphone ${clientState.microphone}.`} Microphone track ${clientState.microphoneTrack}. Worker ${clientState.worker}. Audio ${clientState.audio}. Endpoint ${clientState.endpoint}. Interruption ${clientState.interruption}. Assistant audio tracks ${clientState.assistantAudioTracks}.`
      : `Voice transport ${clientState.transport}. Worker ${clientState.worker}. Audio ${clientState.audio}. Endpoint ${clientState.endpoint}.`;
  const label = isStarting
    ? "Connecting voice transport and requesting microphone access"
    : isRunning
      ? mode
      : voiceUnavailable ||
          (voice?.status.type === "ended" && voice.status.reason === "error")
        ? "Voice unavailable"
        : "Voice";

  if (!isStarting && !isRunning) {
    if (hideIdle) return null;
    return (
      <>
        <button
          type="button"
          className="flex size-9 items-center justify-center rounded-full border border-[#d9adb9] bg-white/80 text-[#7d1f3b] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Start voice input"
          title={
            textRunActive
              ? "Finish the current response before connecting"
              : label
          }
          disabled={textRunActive}
          onClick={() => {
            setVoiceTargetError("");
            const remoteId = aui.threadListItem.getState().remoteId;
            const generation = remoteId
              ? readConversationLink(remoteId)
              : undefined;
            if (!generation) {
              setVoiceTargetError(
                "Send a message in this conversation before starting voice.",
              );
              return;
            }
            obaritoVoiceAdapter.setTarget({
              conversationId: generation.conversationId,
              generationCreatedAt: generation.generationCreatedAt,
            });
            connect();
          }}
        >
          <MicIcon className="size-4" />
        </button>
        {label === "Voice unavailable" && (
          <span className="sr-only" role="status">
            Voice unavailable. Try again.
          </span>
        )}
        {voiceTargetError && (
          <span className="sr-only" role="status">
            {voiceTargetError}
          </span>
        )}
      </>
    );
  }

  return (
    <div
      className="flex items-center gap-1"
      role="group"
      aria-label={`${label}. ${readiness}`}
      data-voice-transport={clientState.transport}
      data-voice-microphone={clientState.microphone}
      data-voice-microphone-track={clientState.microphoneTrack}
      data-voice-audio={clientState.audio}
      data-voice-endpoint={clientState.endpoint}
      data-voice-worker={clientState.worker}
      data-voice-assistant-audio-tracks={clientState.assistantAudioTracks}
      data-voice-microphone-bytes-sent={clientState.microphoneBytesSent}
      data-voice-assistant-bytes-received={clientState.assistantBytesReceived}
      data-voice-interruption={clientState.interruption}
    >
      <button
        type="button"
        className="flex size-9 items-center justify-center rounded-full border border-[#7d1f3b] bg-[#7d1f3b] text-white focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
        aria-label={
          isStarting
            ? "Cancel voice connection"
            : voice?.isMuted
              ? "Unmute microphone"
              : "Mute microphone"
        }
        title={label}
        onClick={() =>
          isStarting || !voice
            ? disconnect()
            : voice.isMuted
              ? unmute()
              : mute()
        }
      >
        {isStarting ? (
          <span className="size-4 animate-pulse rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
        ) : voice?.mode === "speaking" ? (
          <Volume2Icon
            className={`size-4 ${
              voice.isMuted ? "opacity-60" : "animate-pulse"
            }`}
          />
        ) : voice?.isMuted ? (
          <MicOffIcon className="size-4" />
        ) : (
          <MicIcon className="size-4 animate-pulse motion-reduce:animate-none" />
        )}
      </button>
      {isRunning && (
        <button
          type="button"
          className="flex size-9 items-center justify-center rounded-full border border-[#d9adb9] bg-white/80 text-[#7d1f3b] focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
          aria-label="Stop voice input"
          title="Stop voice conversation"
          onClick={() => disconnect()}
        >
          <PhoneOffIcon className="size-4" />
        </button>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {readiness}
      </span>
    </div>
  );
};

const KnowledgeCitationList: FC<{
  citations: PublicKnowledgeAnswer["citations"];
}> = ({ citations }) => {
  if (citations.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1 text-xs text-[#71545e]">
      {citations.map((citation) => (
        <li key={citation.id}>
          {citation.url ? (
            <a
              href={citation.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              {citation.title}
            </a>
          ) : (
            <span>{citation.title}</span>
          )}
          {citation.snippet ? ` — ${citation.snippet}` : ""}
          <span className="block">
            {citation.provenance.licenseRef} · {citation.provenance.language} ·{" "}
            {citation.provenance.digest}
          </span>
        </li>
      ))}
    </ul>
  );
};

const verificationLabel = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const record = value as Record<string, unknown>;
  const status = record.status;
  return status === "reviewed"
    ? "Reviewed"
    : status === "unverified"
      ? "Unverified"
      : undefined;
};

const publicText = (value: unknown, maxLength = 128) =>
  typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : undefined;

const publicRecordText = (
  record: Record<string, unknown>,
  keys: readonly string[],
) => {
  for (const key of keys) {
    const value = publicText(record[key]);
    if (value) return value;
  }
};

const knowledgeStatusCopy = (language: string) => {
  const normalized = language.toLowerCase();
  if (normalized.startsWith("bn")) {
    return {
      reviewed: "পর্যালোচিত",
      unverified: "অযাচাইকৃত",
      missing: "তথ্য অনুপস্থিত",
      conflict: "পরস্পরবিরোধী",
      stale: "পুরোনো",
    };
  }
  if (normalized.startsWith("ur")) {
    return {
      reviewed: "جائزہ لیا گیا",
      unverified: "غیر تصدیق شدہ",
      missing: "معلومات موجود نہیں",
      conflict: "تعارض",
      stale: "پرانی",
    };
  }
  return {
    reviewed: "Reviewed",
    unverified: "Unverified",
    missing: "Missing",
    conflict: "Conflict",
    stale: "Stale",
  };
};

const KnowledgeResultCard: FC<{
  item: PublicKnowledgeResult;
  compareSelected: boolean;
  primarySelected: boolean;
  onCompareChange: (selected: boolean) => void;
  onPrimary: () => void;
}> = ({
  item,
  compareSelected,
  primarySelected,
  onCompareChange,
  onPrimary,
}) => {
  const verification = item.verification;
  const business = verificationLabel(verification.business);
  const geographic = verificationLabel(verification.geographic);
  const statusCopy = knowledgeStatusCopy(
    typeof navigator === "undefined" ? "en" : navigator.language || "en",
  );
  const freshness = publicText(verification.freshnessAt, 64);
  const capability = publicRecordText(item.entity, [
    "service",
    "capability",
    "category",
  ]);
  const authorizedArea = publicRecordText(item.entity, [
    "authorizedArea",
    "authorized_area",
    "area",
  ]);
  const disclosureStatus =
    verification.status === "conflict"
      ? statusCopy.conflict
      : verification.status === "missing"
        ? statusCopy.missing
        : verification.status === "stale"
          ? statusCopy.stale
          : business === "Reviewed"
            ? statusCopy.reviewed
            : business === "Unverified"
              ? statusCopy.unverified
              : undefined;
  const sanitizedStructuredData = sanitizePublicStructuredData(
    item.structuredData,
  );
  return (
    <article className="rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="font-semibold text-[#3d1824]">{item.title}</h4>
          <p className="mt-1 text-sm text-[#71545e]">{item.snippet}</p>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-xs text-[#71545e]">
          <input
            type="checkbox"
            checked={compareSelected}
            onChange={(event) => onCompareChange(event.target.checked)}
          />
          Compare
        </label>
      </div>
      {(business || geographic) && (
        <p className="mt-2 text-xs text-[#8d6874]">
          {business ? `Business verification: ${business}.` : ""}
          {geographic
            ? `${business ? " " : ""}Geographic verification: ${geographic}.`
            : ""}
        </p>
      )}
      {(capability || authorizedArea || disclosureStatus || freshness) && (
        <dl className="mt-2 grid gap-1 text-xs text-[#71545e] sm:grid-cols-2">
          {capability && (
            <>
              <dt className="font-medium">Service/capability</dt>
              <dd>{capability}</dd>
            </>
          )}
          {authorizedArea && (
            <>
              <dt className="font-medium">Authorized area</dt>
              <dd>{authorizedArea}</dd>
            </>
          )}
          {disclosureStatus && (
            <>
              <dt className="font-medium">Status</dt>
              <dd>{disclosureStatus}</dd>
            </>
          )}
          {freshness && (
            <>
              <dt className="font-medium">Freshness</dt>
              <dd>
                <time dateTime={freshness}>{freshness}</time>
              </dd>
            </>
          )}
        </dl>
      )}
      <label className="mt-2 flex items-center gap-2 text-xs text-[#71545e]">
        <input
          type="radio"
          name="knowledge-primary"
          checked={primarySelected}
          onChange={onPrimary}
          disabled={!compareSelected}
        />
        Preferred result for this comparison
      </label>
      <KnowledgeCitationList citations={item.citation.references} />
      <details className="mt-2 text-xs text-[#71545e]">
        <summary className="cursor-pointer">Structured data</summary>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-2 whitespace-pre-wrap">
          {JSON.stringify(sanitizedStructuredData, null, 2)}
        </pre>
      </details>
    </article>
  );
};

const comparisonSubjectTitle = (subject: Record<string, unknown>) => {
  if (typeof subject.title === "string") return subject.title;
  const entity = subject.entity;
  if (entity && typeof entity === "object" && !Array.isArray(entity)) {
    const record = entity as Record<string, unknown>;
    for (const key of ["label", "name", "title"] as const) {
      if (typeof record[key] === "string") return record[key];
    }
  }
  return typeof subject.entityId === "string"
    ? subject.entityId
    : "Knowledge subject";
};

const KnowledgeComparisonView: FC<{
  comparison: PublicKnowledgeComparison;
}> = ({ comparison }) => (
  <section className="mt-3 space-y-3" aria-label="Knowledge comparison">
    {comparison.subjects.map((subject, index) => (
      <article
        key={`${comparisonSubjectTitle(subject)}:${index}`}
        className="rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3"
      >
        <h4 className="font-semibold">{comparisonSubjectTitle(subject)}</h4>
        {comparison.selection?.entityId === subject.entityId && (
          <p className="text-xs font-medium text-[#7d1f3b]">Selected</p>
        )}
        {typeof subject.snippet === "string" && (
          <p className="mt-1 text-sm text-[#71545e]">{subject.snippet}</p>
        )}
        {subject.facets !== undefined && (
          <details className="mt-2 text-xs text-[#71545e]">
            <summary className="cursor-pointer">Grounded facets</summary>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-2 whitespace-pre-wrap">
              {JSON.stringify(subject.facets, null, 2)}
            </pre>
          </details>
        )}
      </article>
    ))}
    {comparison.facets && (
      <details className="text-xs text-[#71545e]">
        <summary className="cursor-pointer">Comparison facets</summary>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-2 whitespace-pre-wrap">
          {JSON.stringify(comparison.facets, null, 2)}
        </pre>
      </details>
    )}
    <KnowledgeCitationList citations={comparison.citations} />
  </section>
);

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
  const [searchResults, setSearchResults] = useState<
    PublicKnowledgeResult[] | undefined
  >();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<PublicKnowledgeAnswer>();
  const [comparisonEntityIds, setComparisonEntityIds] = useState<string[]>([]);
  const [comparisonPrimaryId, setComparisonPrimaryId] = useState<string>();
  const [comparison, setComparison] = useState<PublicKnowledgeComparison>();
  const [contributionTitle, setContributionTitle] = useState("");
  const [contributionText, setContributionText] = useState("");
  const [contributionKind, setContributionKind] = useState<
    "service" | "business"
  >("service");
  const [contributionServiceType, setContributionServiceType] = useState("");
  const [contributionArea, setContributionArea] = useState("");
  const [contributionMapEnabled, setContributionMapEnabled] = useState(false);
  const [contributionLatitude, setContributionLatitude] = useState("");
  const [contributionLongitude, setContributionLongitude] = useState("");
  const [contributionMapRadius, setContributionMapRadius] = useState("500");
  const [contributionDraftReady, setContributionDraftReady] = useState(false);
  const contributionDraftStorageWarning = useRef(false);
  const [contributionFile, setContributionFile] = useState<File>();
  const [publicationConsent, setPublicationConsent] = useState(false);
  const [submission, setSubmission] = useState("");
  const [contributionProposal, setContributionProposal] = useState<
    PreparedKnowledgeContribution & { title: string; text: string }
  >();
  const [contributionConsented, setContributionConsented] = useState(false);
  const [contributors, setContributors] = useState<ContributorItem[]>();
  const searchAbortRef = useRef<AbortController | undefined>(undefined);
  const correctionAbortRef = useRef<AbortController | undefined>(undefined);
  const withdrawalAbortRef = useRef<AbortController | undefined>(undefined);
  const [correctionItem, setCorrectionItem] = useState<ContributorItem>();
  const [correctionTitle, setCorrectionTitle] = useState("");
  const [correctionText, setCorrectionText] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionPreview, setCorrectionPreview] = useState(false);
  const [withdrawalItem, setWithdrawalItem] = useState<ContributorItem>();
  const [withdrawalReason, setWithdrawalReason] = useState("");
  const [withdrawalPreview, setWithdrawalPreview] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const stored = sessionStorage.getItem(CONTRIBUTION_DRAFT_KEY);
        if (stored) {
          const draft = readContributionDraft(JSON.parse(stored));
          if (!draft) {
            sessionStorage.removeItem(CONTRIBUTION_DRAFT_KEY);
            setSubmission(
              "The saved contribution draft was invalid and was not restored.",
            );
          } else {
            setContributionKind(draft.kind);
            setContributionTitle(draft.title);
            setContributionText(draft.text);
            setContributionServiceType(draft.serviceType);
            setContributionArea(draft.areaServed);
            setContributionMapEnabled(draft.mapEnabled);
            setContributionLatitude(draft.latitude);
            setContributionLongitude(draft.longitude);
            setContributionMapRadius(draft.radiusMeters);
          }
        }
      } catch {
        setSubmission(
          "Contribution draft recovery is unavailable in this browser session.",
        );
      } finally {
        setContributionDraftReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!contributionDraftReady) return;
    try {
      if (
        !contributionTitle &&
        !contributionText &&
        !contributionServiceType &&
        !contributionArea &&
        !contributionMapEnabled &&
        !contributionLatitude &&
        !contributionLongitude
      ) {
        sessionStorage.removeItem(CONTRIBUTION_DRAFT_KEY);
        return;
      }
      sessionStorage.setItem(
        CONTRIBUTION_DRAFT_KEY,
        JSON.stringify({
          kind: contributionKind,
          title: contributionTitle,
          text: contributionText,
          serviceType: contributionServiceType,
          areaServed: contributionArea,
          mapEnabled: contributionMapEnabled,
          latitude: contributionLatitude,
          longitude: contributionLongitude,
          radiusMeters: contributionMapRadius,
        }),
      );
    } catch {
      if (!contributionDraftStorageWarning.current) {
        contributionDraftStorageWarning.current = true;
        setSubmission(
          "The contribution draft could not be saved; it remains available only while this panel is open.",
        );
      }
    }
  }, [
    contributionArea,
    contributionDraftReady,
    contributionKind,
    contributionLatitude,
    contributionLongitude,
    contributionMapEnabled,
    contributionMapRadius,
    contributionServiceType,
    contributionText,
    contributionTitle,
  ]);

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
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setLoading(true);
    setError("");
    setSearchResults(undefined);
    setComparison(undefined);
    setComparisonEntityIds([]);
    setComparisonPrimaryId(undefined);
    try {
      const response = await fetch(
        apiUrl(
          publicKnowledgeSearchUrl(
            search.trim(),
            navigator.language?.slice(0, 35) || "en",
          ),
        ),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      const body = await response.json();
      if (!response.ok) {
        setError(
          typeof body.code === "string"
            ? body.code
            : `Search failed (${response.status})`,
        );
      } else {
        const result = readPublicKnowledgeSearch(body);
        if (!result) {
          setError("Knowledge search returned an invalid response.");
        } else {
          setSearchResults(result.items);
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setError("Knowledge search is unavailable.");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const runAnswer = async () => {
    if (!question.trim()) return;
    setLoading(true);
    setError("");
    setAnswer(undefined);
    try {
      const response = await requestPublicKnowledgeAnswer(
        question,
        navigator.language || "en",
      );
      const body = await response.json();
      const result = response.ok ? readPublicKnowledgeAnswer(body) : undefined;
      if (!result) {
        setError(
          typeof body.code === "string"
            ? body.code
            : `Knowledge answer failed (${response.status})`,
        );
      } else {
        setAnswer(result);
      }
    } catch {
      setError("Knowledge answer is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const runComparison = async () => {
    if (comparisonEntityIds.length < 2) return;
    setLoading(true);
    setError("");
    setComparison(undefined);
    try {
      const response = await requestPublicKnowledgeComparison(
        comparisonEntityIds,
        comparisonPrimaryId,
        navigator.language || "en",
      );
      const body = await response.json();
      const result = response.ok
        ? readPublicKnowledgeComparison(body)
        : undefined;
      if (!result) {
        setError(
          typeof body.code === "string"
            ? body.code
            : `Knowledge comparison failed (${response.status})`,
        );
      } else {
        setComparison(result);
      }
    } catch {
      setError("Knowledge comparison is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const uploadPrivateContributionFile = async (
    proposal: PreparedKnowledgeContribution,
    title: string,
    file: File,
  ) => {
    try {
      const response = await requestPrivateKnowledgeFileContribution(
        {
          entityId: proposal.entityId,
          language: navigator.language?.slice(0, 35) || "en",
          predicate: `${title} - private file evidence`.slice(0, 500),
          file,
        },
        crypto.randomUUID(),
        proposal.ifMatch,
      );
      const body = await response.json().catch(() => undefined);
      if (!response.ok) {
        setSubmission(
          `Text proposal prepared, but private file evidence was not accepted: ${
            typeof body?.code === "string"
              ? body.code
              : `request failed (${response.status})`
          }.`,
        );
        return;
      }
      setContributionFile(undefined);
      setSubmission(
        "Text proposal and private file evidence are prepared for review. Publication consent has not been granted.",
      );
    } catch {
      setSubmission(
        "Text proposal prepared, but private file evidence is unavailable.",
      );
    }
  };

  const prepareContribution = async () => {
    if (!contributionTitle.trim() || !contributionText.trim()) {
      setSubmission("Title and information are required.");
      return;
    }
    if (
      contributionFile &&
      (contributionFile.size <= 0 ||
        contributionFile.size > 10 * 1024 * 1024 ||
        contributionFile.type.toLocaleLowerCase("en-US").startsWith("audio/"))
    ) {
      setSubmission(
        "Private file evidence must be a non-audio file no larger than 10 MB.",
      );
      return;
    }
    if (contributionKind === "business" && !contributionServiceType.trim()) {
      setSubmission("A business service type is required.");
      return;
    }
    const latitude = Number(contributionLatitude);
    const longitude = Number(contributionLongitude);
    const radiusMeters = Number(contributionMapRadius);
    if (
      contributionMapEnabled &&
      (!contributionLatitude.trim() ||
        !contributionLongitude.trim() ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180 ||
        !Number.isInteger(radiusMeters) ||
        radiusMeters < 100 ||
        radiusMeters > 10_000)
    ) {
      setSubmission(
        "A valid public latitude, longitude and 100–10,000 metre radius are required.",
      );
      return;
    }
    setLoading(true);
    setError("");
    setContributionProposal(undefined);
    setContributionConsented(false);
    setPublicationConsent(false);
    const title = contributionTitle.trim();
    const text = contributionText.trim();
    const value =
      contributionKind === "business"
        ? {
            schemaType: "LocalBusiness" as const,
            name: title,
            alternateNames: [],
            description: text,
            serviceType: contributionServiceType.trim(),
            areaServed: contributionArea
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
              .slice(0, 20),
            ...(contributionMapEnabled
              ? { mapLocation: { latitude, longitude, radiusMeters } }
              : {}),
          }
        : text;
    try {
      const response = await fetch(
        apiUrl("/api/knowledge/v1/knowledge/contributions/prepare"),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            kind: contributionKind,
            label: title,
            aliases: [],
            language: navigator.language?.slice(0, 35) || "en",
            predicate:
              contributionKind === "business" ? "Business profile" : title,
            value,
            attribution: "Contributed through OBARITO",
            rights: {
              retrieve: true,
              redistribute: false,
              commercialize: false,
              train: false,
              publicAuthorized: false,
            },
            query: title.slice(0, 500),
          }),
        },
      );
      const body = await response.json();
      const proposal = response.ok
        ? readPreparedKnowledgeContribution(body)
        : undefined;
      if (!proposal) {
        setSubmission(
          body.code === "knowledge.proposal_duplicate"
            ? "A matching proposal is already awaiting review. Inspect my contributions."
            : typeof body.code === "string"
              ? body.code
              : `Contribution proposal failed (${response.status})`,
        );
      } else {
        setContributionProposal({ ...proposal, title, text });
        if (contributionFile) {
          await uploadPrivateContributionFile(
            proposal,
            title,
            contributionFile,
          );
        } else {
          setSubmission(
            "Proposal prepared for review. Publication consent has not been granted.",
          );
        }
      }
    } catch {
      setSubmission("Contribution proposal is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const grantPublicationConsent = async () => {
    if (!contributionProposal || !publicationConsent) return;
    setLoading(true);
    setSubmission("");
    try {
      const response = await fetch(
        apiUrl(
          `/api/knowledge/v1/knowledge/contributions/${contributionProposal.id}/consent`,
        ),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
            "if-match": contributionProposal.ifMatch,
          },
          body: JSON.stringify({ publicRetrieval: true }),
        },
      );
      const body = await response.json().catch(() => undefined);
      if (!response.ok) {
        setSubmission(
          typeof body?.code === "string"
            ? body.code
            : `Publication consent failed (${response.status})`,
        );
      } else {
        setContributionConsented(true);
        setPublicationConsent(false);
        try {
          sessionStorage.removeItem(CONTRIBUTION_DRAFT_KEY);
        } catch {
          contributionDraftStorageWarning.current = true;
        }
        setContributionTitle("");
        setContributionText("");
        setContributionServiceType("");
        setContributionArea("");
        setContributionMapEnabled(false);
        setContributionLatitude("");
        setContributionLongitude("");
        setContributionMapRadius("500");
        setSubmission(
          "Publication consent recorded. Public availability remains subject to the review workflow.",
        );
      }
    } catch {
      setSubmission("Publication consent is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const loadContributions = async () => {
    setLoading(true);
    setError("");
    setContributors(undefined);
    try {
      const response = await fetch(
        apiUrl(
          "/api/knowledge/v1/knowledge/contributors/me/contributions?limit=25",
        ),
      );
      const body = await response.json();
      const items = response.ok ? readContributorItems(body) : undefined;
      if (!items) {
        setError(
          typeof body.code === "string"
            ? body.code
            : `Contribution inspection failed (${response.status})`,
        );
      } else {
        setContributors(items);
      }
    } catch {
      setError("Contribution inspection is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const openCorrectionPreview = (item: ContributorItem) => {
    setCorrectionItem(item);
    setCorrectionTitle(item.structuredProfile?.name ?? item.title);
    setCorrectionText(item.structuredProfile?.description ?? item.title);
    setCorrectionReason("");
    setCorrectionPreview(false);
  };

  const submitContributionCorrection = async () => {
    if (!correctionItem || !correctionPreview) return;
    const action = authorizedContributorAction(
      correctionItem,
      "correctKnowledgeContribution",
    );
    if (!action) {
      setSubmission("This account cannot correct the selected contribution.");
      return;
    }
    const ifMatch = correctionItem.entityVersion
      ? `"${correctionItem.entityVersion}"`
      : correctionItem.ifMatch;
    if (
      !correctionTitle.trim() ||
      !correctionText.trim() ||
      !correctionItem.entityId ||
      !ifMatch
    ) {
      setSubmission(
        "A title, corrected information, entity ID, and current If-Match version are required.",
      );
      return;
    }
    correctionAbortRef.current?.abort();
    const controller = new AbortController();
    correctionAbortRef.current = controller;
    setLoading(true);
    setSubmission("");
    try {
      const response = await requestContributionCorrection(
        action,
        correctionItem.id,
        correctionItem.entityId ?? "",
        [
          {
            predicate: correctionTitle.trim().slice(0, 200),
            value: correctionItem.structuredProfile
              ? {
                  ...correctionItem.structuredProfile,
                  name: correctionTitle.trim().slice(0, 500),
                  description: correctionText.trim().slice(0, 4096),
                }
              : correctionText.trim().slice(0, 4096),
            sourceIds: correctionItem.sourceIds,
          },
        ],
        correctionReason.trim(),
        ifMatch,
        crypto.randomUUID(),
        (input, init) => fetch(input, { ...init, signal: controller.signal }),
      );
      if (controller.signal.aborted) return;
      const body = await response.json().catch(() => undefined);
      if (!response.ok) {
        setSubmission(
          response.status === 401 || response.status === 403
            ? "Correction was not authorized for this account."
            : typeof body?.code === "string"
              ? body.code
              : `Correction failed (${response.status})`,
        );
        return;
      }
      setSubmission(
        "Correction submitted for review. The original contribution remains unchanged until accepted.",
      );
      setCorrectionPreview(false);
      setCorrectionItem(undefined);
      await loadContributions();
    } catch {
      if (!controller.signal.aborted) {
        setSubmission("Correction submission is unavailable.");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const openWithdrawalPreview = (item: ContributorItem) => {
    setWithdrawalItem(item);
    setWithdrawalReason("");
    setWithdrawalPreview(false);
  };

  const submitContributionWithdrawal = async () => {
    if (!withdrawalItem || !withdrawalPreview) return;
    const action = authorizedContributorAction(
      withdrawalItem,
      "withdrawKnowledgeContribution",
    );
    if (!action) {
      setSubmission("This account cannot withdraw the selected contribution.");
      return;
    }
    const ifMatch = withdrawalItem.publicationVersion
      ? `"${withdrawalItem.publicationVersion}"`
      : withdrawalItem.ifMatch;
    if (!ifMatch) {
      setSubmission("A current If-Match version is required for withdrawal.");
      return;
    }
    withdrawalAbortRef.current?.abort();
    const controller = new AbortController();
    withdrawalAbortRef.current = controller;
    setLoading(true);
    setSubmission("");
    try {
      const response = await requestContributionWithdrawal(
        action,
        withdrawalItem.publicationId ?? withdrawalItem.id,
        withdrawalReason.trim(),
        ifMatch,
        crypto.randomUUID(),
        (input, init) => fetch(input, { ...init, signal: controller.signal }),
      );
      if (controller.signal.aborted) return;
      const body = await response.json().catch(() => undefined);
      if (!response.ok) {
        setSubmission(
          response.status === 401 || response.status === 403
            ? "Withdrawal was not authorized for this account."
            : typeof body?.code === "string"
              ? body.code
              : `Withdrawal failed (${response.status})`,
        );
        return;
      }
      setSubmission(
        "Withdrawal submitted and attribution access remains visible only through the authorized status.",
      );
      setWithdrawalPreview(false);
      setWithdrawalItem(undefined);
      await loadContributions();
    } catch {
      if (!controller.signal.aborted) {
        setSubmission("Withdrawal submission is unavailable.");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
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
              <div>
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
                {searchResults && (
                  <div className="mt-3 space-y-2">
                    {searchResults.length === 0 ? (
                      <p className="rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3 text-sm text-[#71545e]">
                        No public knowledge matches were returned.
                      </p>
                    ) : (
                      <>
                        <PublicKnowledgeMap items={searchResults} />
                        {searchResults.map((item) => (
                          <KnowledgeResultCard
                            key={`${item.publicationId}:${item.selection.revisionId}`}
                            item={item}
                            compareSelected={comparisonEntityIds.includes(
                              item.selection.entityId,
                            )}
                            primarySelected={
                              comparisonPrimaryId === item.selection.entityId
                            }
                            onCompareChange={(selected) => {
                              const entityId = item.selection.entityId;
                              setComparisonEntityIds((current) => {
                                if (selected) {
                                  setComparisonPrimaryId(
                                    (primary) => primary ?? entityId,
                                  );
                                  return current.includes(entityId) ||
                                    current.length >= 10
                                    ? current
                                    : [...current, entityId];
                                }
                                setComparisonPrimaryId((primary) =>
                                  primary === entityId ? undefined : primary,
                                );
                                return current.filter((id) => id !== entityId);
                              });
                            }}
                            onPrimary={() =>
                              setComparisonPrimaryId(item.selection.entityId)
                            }
                          />
                        ))}
                      </>
                    )}
                    {searchResults.length > 0 && (
                      <button
                        type="button"
                        className="rounded-xl bg-[#7d1f3b] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={comparisonEntityIds.length < 2}
                        onClick={() => void runComparison()}
                      >
                        Compare {comparisonEntityIds.length} selected
                      </button>
                    )}
                    {comparison && (
                      <KnowledgeComparisonView comparison={comparison} />
                    )}
                  </div>
                )}
              </div>
              <div className="border-t border-[#ead8dd] pt-5">
                <label className="mb-2 block text-sm font-medium">
                  Ask a grounded public question
                </label>
                <div className="flex gap-2">
                  <input
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void runAnswer();
                    }}
                    className="min-w-0 flex-1 rounded-xl border border-[#d9adb9] px-3 py-2.5"
                    placeholder="Ask about the available evidence"
                  />
                  <button
                    type="button"
                    className="rounded-xl bg-[#7d1f3b] px-4 py-2 text-sm font-semibold text-white"
                    onClick={() => void runAnswer()}
                  >
                    Answer
                  </button>
                </div>
                {answer && (
                  <article
                    className="mt-3 rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3"
                    aria-label="Grounded answer"
                  >
                    <p className="text-sm whitespace-pre-wrap">{answer.text}</p>
                    <KnowledgeCitationList citations={answer.citations} />
                  </article>
                )}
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
                  <label className="grid gap-1 text-sm text-[#71545e]">
                    <span>Contribution type</span>
                    <select
                      className="rounded-xl border border-[#d9adb9] bg-white px-3 py-2.5 text-[#3d1824]"
                      value={contributionKind}
                      onChange={(event) =>
                        setContributionKind(
                          event.target.value === "business"
                            ? "business"
                            : "service",
                        )
                      }
                    >
                      <option value="service">Service information</option>
                      <option value="business">Business profile</option>
                    </select>
                  </label>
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
                  {contributionKind === "business" && (
                    <fieldset className="grid gap-3 rounded-xl border border-[#ead8dd] p-3">
                      <legend className="px-1 text-sm font-medium">
                        Structured business details
                      </legend>
                      <input
                        value={contributionServiceType}
                        onChange={(event) =>
                          setContributionServiceType(event.target.value)
                        }
                        className="rounded-xl border border-[#d9adb9] px-3 py-2.5"
                        placeholder="Service type"
                      />
                      <input
                        value={contributionArea}
                        onChange={(event) =>
                          setContributionArea(event.target.value)
                        }
                        className="rounded-xl border border-[#d9adb9] px-3 py-2.5"
                        placeholder="Areas served, separated by commas"
                      />
                      <label className="flex items-start gap-2 text-sm text-[#71545e]">
                        <input
                          type="checkbox"
                          checked={contributionMapEnabled}
                          onChange={(event) =>
                            setContributionMapEnabled(event.target.checked)
                          }
                        />
                        Include an explicitly public map location after review
                        and publication consent.
                      </label>
                      {contributionMapEnabled && (
                        <div className="grid gap-3 sm:grid-cols-3">
                          <input
                            type="number"
                            min={-90}
                            max={90}
                            step="any"
                            value={contributionLatitude}
                            onChange={(event) =>
                              setContributionLatitude(event.target.value)
                            }
                            className="rounded-xl border border-[#d9adb9] px-3 py-2.5"
                            placeholder="Latitude"
                            aria-label="Public map latitude"
                          />
                          <input
                            type="number"
                            min={-180}
                            max={180}
                            step="any"
                            value={contributionLongitude}
                            onChange={(event) =>
                              setContributionLongitude(event.target.value)
                            }
                            className="rounded-xl border border-[#d9adb9] px-3 py-2.5"
                            placeholder="Longitude"
                            aria-label="Public map longitude"
                          />
                          <input
                            type="number"
                            min={100}
                            max={10000}
                            step={100}
                            value={contributionMapRadius}
                            onChange={(event) =>
                              setContributionMapRadius(event.target.value)
                            }
                            className="rounded-xl border border-[#d9adb9] px-3 py-2.5"
                            placeholder="Radius (m)"
                            aria-label="Public map radius in metres"
                          />
                        </div>
                      )}
                    </fieldset>
                  )}
                  <label className="grid gap-1 text-sm text-[#71545e]">
                    <span>Optional private file evidence (up to 10 MB)</span>
                    <input
                      type="file"
                      className="rounded-xl border border-[#d9adb9] px-3 py-2.5 text-sm"
                      aria-label="Optional private contribution file"
                      onChange={(event) =>
                        setContributionFile(event.target.files?.[0])
                      }
                    />
                  </label>
                  {contributionFile && (
                    <p className="text-xs text-[#8d6874]">
                      {contributionFile.name} will create a separate private
                      source. Files are never published by this action.
                    </p>
                  )}
                  <p className="text-sm text-[#71545e]">
                    Publication is a separate confirmation action after this
                    proposal has been reviewed.
                  </p>
                  <button
                    type="button"
                    className="justify-self-start rounded-xl border border-[#d9adb9] px-3 py-2 text-sm font-semibold text-[#7d1f3b] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={accountName.startsWith("Guest")}
                    onClick={() => void prepareContribution()}
                  >
                    Prepare proposal
                  </button>
                  {contributionProposal && (
                    <section
                      className="space-y-3 rounded-xl border border-[#ead8dd] bg-[#fffafb] p-3"
                      aria-label="Contribution proposal"
                    >
                      <h4 className="font-semibold">
                        {contributionProposal.title}
                      </h4>
                      <p className="text-sm whitespace-pre-wrap">
                        {contributionProposal.text}
                      </p>
                      <p className="text-xs text-[#8d6874]">
                        Revision {contributionProposal.revisionId}
                      </p>
                      <label className="flex items-start gap-2 text-sm text-[#71545e]">
                        <input
                          type="checkbox"
                          checked={publicationConsent}
                          disabled={contributionConsented}
                          onChange={(event) =>
                            setPublicationConsent(event.target.checked)
                          }
                        />
                        I have reviewed this proposal and explicitly consent to
                        request publication.
                      </label>
                      <button
                        type="button"
                        className="rounded-xl border border-[#ead8dd] px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={!publicationConsent || contributionConsented}
                        aria-disabled={
                          !publicationConsent || contributionConsented
                        }
                        onClick={() => void grantPublicationConsent()}
                      >
                        Grant publication consent
                      </button>
                      {contributionFile && (
                        <button
                          type="button"
                          className="rounded-xl border border-[#ead8dd] px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={loading}
                          onClick={async () => {
                            setLoading(true);
                            await uploadPrivateContributionFile(
                              contributionProposal,
                              contributionProposal.title,
                              contributionFile,
                            );
                            setLoading(false);
                          }}
                        >
                          Retry private file evidence
                        </button>
                      )}
                    </section>
                  )}
                  {submission && (
                    <p className="text-sm text-[#71545e]" role="status">
                      {submission}
                    </p>
                  )}
                  <button
                    type="button"
                    className="justify-self-start rounded-xl border border-[#ead8dd] px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={accountName.startsWith("Guest")}
                    onClick={() => void loadContributions()}
                  >
                    Inspect my contributions
                  </button>
                  {contributors && (
                    <section
                      className="space-y-2"
                      aria-label="My contributions"
                    >
                      {contributors.length === 0 ? (
                        <p className="text-sm text-[#71545e]">
                          No contributions are available.
                        </p>
                      ) : (
                        contributors.map((item) => (
                          <article
                            key={item.id}
                            className="rounded-xl border border-[#ead8dd] p-3 text-sm"
                          >
                            <p className="font-semibold">{item.title}</p>
                            <p className="text-[#71545e]">
                              Status: {item.state}
                            </p>
                            <p className="text-xs text-[#8d6874]">
                              Utilization: {item.utilization.count} total,{" "}
                              {item.utilization.eligible} eligible,{" "}
                              {item.utilization.excluded} excluded,{" "}
                              {item.utilization.held} held.
                            </p>
                            <p className="text-xs text-[#8d6874]">
                              {new Date(item.createdAt).toLocaleDateString()}
                            </p>
                            {accountName.startsWith("Guest") ? (
                              <p className="mt-2 text-xs text-[#8d6874]">
                                Sign-in is required to inspect or manage
                                attribution.
                              </p>
                            ) : (
                              <div className="mt-3 flex flex-wrap gap-2">
                                {authorizedContributorAction(
                                  item,
                                  "correctKnowledgeContribution",
                                ) && (
                                  <button
                                    type="button"
                                    className="rounded-lg border border-[#d9adb9] px-3 py-2 text-xs font-semibold"
                                    onClick={() => openCorrectionPreview(item)}
                                  >
                                    Correct
                                  </button>
                                )}
                                {authorizedContributorAction(
                                  item,
                                  "withdrawKnowledgeContribution",
                                ) && (
                                  <button
                                    type="button"
                                    className="rounded-lg border border-[#d9adb9] px-3 py-2 text-xs font-semibold"
                                    onClick={() => openWithdrawalPreview(item)}
                                  >
                                    Withdraw
                                  </button>
                                )}
                              </div>
                            )}
                          </article>
                        ))
                      )}
                    </section>
                  )}
                  {correctionItem && (
                    <section
                      className="rounded-xl border border-[#d9adb9] bg-white p-3"
                      aria-label="Correction preview"
                    >
                      <h4 className="font-semibold">Correction preview</h4>
                      <div className="mt-3 grid gap-2">
                        <label className="text-xs">
                          Title
                          <input
                            value={correctionTitle}
                            onChange={(event) =>
                              setCorrectionTitle(event.target.value)
                            }
                            className="mt-1 w-full rounded-lg border border-[#d9adb9] px-3 py-2"
                          />
                        </label>
                        <label className="text-xs">
                          Corrected information
                          <textarea
                            value={correctionText}
                            onChange={(event) =>
                              setCorrectionText(event.target.value)
                            }
                            className="mt-1 min-h-24 w-full resize-y rounded-lg border border-[#d9adb9] px-3 py-2"
                          />
                        </label>
                        <label className="text-xs">
                          Reason
                          <textarea
                            value={correctionReason}
                            onChange={(event) =>
                              setCorrectionReason(event.target.value)
                            }
                            className="mt-1 min-h-20 w-full resize-y rounded-lg border border-[#d9adb9] px-3 py-2"
                          />
                        </label>
                      </div>
                      {!correctionItem.entityId && (
                        <p className="mt-2 text-xs text-[#7d1f3b]">
                          A server-owned entity ID is not available for this
                          contribution. Cancellation is the safe option.
                        </p>
                      )}
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className="rounded-lg border border-[#d9adb9] px-3 py-2 text-xs"
                          onClick={() => {
                            setCorrectionPreview(false);
                            setCorrectionItem(undefined);
                          }}
                        >
                          Cancel
                        </button>
                        {!correctionPreview ? (
                          <button
                            type="button"
                            className="rounded-lg bg-[#7d1f3b] px-3 py-2 text-xs font-semibold text-white"
                            disabled={
                              !correctionTitle.trim() ||
                              !correctionText.trim() ||
                              !correctionItem.entityId ||
                              !correctionItem.ifMatch
                            }
                            onClick={() => setCorrectionPreview(true)}
                          >
                            Review corrected revision
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="rounded-lg bg-[#7d1f3b] px-3 py-2 text-xs font-semibold text-white"
                            onClick={() => void submitContributionCorrection()}
                          >
                            Confirm corrected revision
                          </button>
                        )}
                      </div>
                    </section>
                  )}
                  {withdrawalItem && (
                    <section
                      className="rounded-xl border border-[#d9adb9] bg-white p-3"
                      aria-label="Withdrawal preview"
                    >
                      <h4 className="font-semibold">Withdrawal preview</h4>
                      <p className="mt-2 text-sm text-[#71545e]">
                        Withdraw &ldquo;{withdrawalItem.title}&rdquo; from
                        authorized use. This is a server-reviewed mutation.
                      </p>
                      <label className="mt-3 block text-xs">
                        Reason
                        <textarea
                          value={withdrawalReason}
                          onChange={(event) =>
                            setWithdrawalReason(event.target.value)
                          }
                          className="mt-1 min-h-20 w-full resize-y rounded-lg border border-[#d9adb9] px-3 py-2"
                        />
                      </label>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className="rounded-lg border border-[#d9adb9] px-3 py-2 text-xs"
                          onClick={() => {
                            setWithdrawalPreview(false);
                            setWithdrawalItem(undefined);
                          }}
                        >
                          Cancel
                        </button>
                        {!withdrawalPreview ? (
                          <button
                            type="button"
                            className="rounded-lg bg-[#7d1f3b] px-3 py-2 text-xs font-semibold text-white"
                            onClick={() => setWithdrawalPreview(true)}
                          >
                            Review withdrawal
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="rounded-lg bg-[#7d1f3b] px-3 py-2 text-xs font-semibold text-white"
                            disabled={!withdrawalItem.ifMatch}
                            onClick={() => void submitContributionWithdrawal()}
                          >
                            Confirm withdrawal
                          </button>
                        )}
                      </div>
                    </section>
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
      body: "Released: Experience-next is now the primary interface at /, with guest access, real text chat, session routing, Knowledge, Economy, account settings, and backend-authenticated LiveKit voice controls.\n\nCompatibility: legacy /preview-next links continue to redirect to their root equivalents.\n\nExperimental: voice transcription and structured result rendering depend on the existing Platform capabilities.\n\nPlanned: consent-based wake-name activation and expanded account workflows.",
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
              '[aria-label="Start voice input"], [aria-label="Cancel voice connection"], [aria-label="Stop voice input"]',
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
                  Voice credentials come from the authenticated Platform
                  session. The interface shows listening or speaking only after
                  microphone activation succeeds.
                </p>
                <div className="mt-3">
                  <VoiceControl />
                </div>
              </div>
              <p className="text-xs text-[#8d6874]">
                Remote assistant audio is attached and played through the
                LiveKit room after the browser grants microphone access.
              </p>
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
    const canonicalUrl = new URL(window.location.href);
    canonicalUrl.searchParams.set("conversation", conversationId);
    window.history.replaceState({}, "", canonicalUrl);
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
        const canonicalUrl = new URL(window.location.href);
        canonicalUrl.searchParams.delete("conversation");
        window.history.replaceState({}, "", canonicalUrl);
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
    configureTaskDraftOwner(draftOwnerFromUser(body.user));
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
    void fetch(apiUrl("/api/chat"))
      .then(async (response) => {
        if (!active) return;
        if (!response.ok) {
          setAccountName("Account scope unavailable");
          return;
        }
        const body = (await response.json()) as {
          user?: { name?: unknown; obaritoKind?: unknown } | null;
        };
        if (!active) return;
        configureTaskDraftOwner(draftOwnerFromUser(body.user));
        setConversationScope(conversationIdentityScope(body.user));
        if (body.user && typeof body.user.name === "string") {
          setAccountName(
            body.user.obaritoKind === "guest"
              ? `${body.user.name} · Guest`
              : body.user.name,
          );
        }
      })
      .catch(() => {
        if (active) setAccountName("Account scope unavailable");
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

  useEffect(() => {
    const listener = (event: Event) => {
      if (
        !(event instanceof CustomEvent) ||
        (event.detail !== "simple" && event.detail !== "conversation")
      ) {
        return;
      }
      setPresentation(event.detail);
      window.localStorage.setItem("obarito-presentation", event.detail);
      if (event.detail === "conversation") void loadHistory();
    };
    window.addEventListener("obarito-presentation-request", listener);
    return () =>
      window.removeEventListener("obarito-presentation-request", listener);
  }, [historySearch]);

  const brand = (
    <button
      type="button"
      className="flex items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
      aria-label={
        presentation === "simple"
          ? "Open Conversation Mode controls"
          : "Return to Simple Mode"
      }
      onClick={() =>
        changePresentation(
          presentation === "simple" ? "conversation" : "simple",
        )
      }
    >
      <img
        src={apiUrl("/obarito/mark.svg")}
        alt=""
        className="size-7 shrink-0 object-contain sm:size-8"
        aria-hidden="true"
      />
      <p className="text-xs font-semibold tracking-[0.12em] text-[#5c1a2d] sm:text-sm">
        OBARITO
      </p>
    </button>
  );

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {presentation === "simple" ? (
        <main className="relative h-dvh overflow-hidden bg-[#fff9fb] text-[#3d1824]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(238,176,195,0.38),transparent_28rem)]" />
          <header className="relative z-10 flex h-16 items-center justify-between px-4 sm:px-7">
            {brand}
            <VoiceControl hideIdle />
          </header>
          <div className="relative h-[calc(100dvh-4rem)] px-3 pb-3 sm:px-6 sm:pb-6">
            <Thread simple assistantName={assistantName} />
            <ConversationRecoveryStatus />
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
              {brand}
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
                aria-label="OBARITO direct routes"
              >
                {[
                  ["Search", "/search"],
                  ["Maps", "/maps"],
                  ["Business", "/business"],
                  ["Government", "/government"],
                  ["Trust", "/trust"],
                  ["Workspace", "/workspace"],
                ].map(([label, href]) => (
                  <a
                    key={href}
                    href={href}
                    className="rounded-lg border border-[#ead8dd] px-2 py-2 text-center text-xs text-[#71545e] hover:bg-[#fff5f7]"
                  >
                    {label}
                  </a>
                ))}
              </nav>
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
