import {
  fromThreadMessageLike,
  type ThreadAssistantMessagePart,
  type ThreadMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import {
  formatObaritoMessageParts,
  parseObaritoResult,
} from "./obarito-result.ts";

type ConversationPart = Exclude<ThreadMessageLike["content"], string>[number];
type ConversationSourcePart = Extract<
  ThreadAssistantMessagePart,
  { type: "source" }
>;

export type ConversationPage = {
  messages: readonly unknown[];
  nextCursor?: string;
};

export type ConversationIdentityScope = {
  kind: "guest" | "authenticated";
  id: string;
};

export type ConversationSummary = {
  conversationId: string;
  title?: string;
  updatedAt?: string;
};

export type ConversationHistoryMessage = {
  parentId: string | null;
  message: ThreadMessage;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isConversationId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value);

export const conversationIdentityScope = (
  user: unknown,
): ConversationIdentityScope => {
  if (!isRecord(user)) return { kind: "guest", id: "guest" };
  const kind = user.obaritoKind === "guest" ? "guest" : "authenticated";
  const id =
    typeof user.id === "string"
      ? user.id
      : typeof user.userId === "string"
        ? user.userId
        : typeof user.name === "string"
          ? user.name
          : kind;
  return { kind, id };
};

export const conversationStoreKey = (scope: ConversationIdentityScope) =>
  `obarito-conversations:${scope.kind}:${scope.id}`;

export const createConversationChatPayload = (
  messages: readonly {
    role: "system" | "user" | "assistant";
    content: string;
  }[],
  conversationId: string | undefined,
  userMessageId: string | undefined,
) => ({
  messages,
  ...(isConversationId(conversationId) ? { conversationId } : {}),
  ...(typeof userMessageId === "string" && userMessageId.length <= 128
    ? { userMessageId }
    : {}),
});

export const readConversationIdentity = (body: unknown) => {
  if (!isRecord(body)) return;
  const conversation = isRecord(body.conversation)
    ? body.conversation
    : undefined;
  const value =
    body.conversationId ??
    body.id ??
    body._id ??
    conversation?.conversationId ??
    conversation?.id ??
    conversation?._id;
  return isConversationId(value) ? value : undefined;
};

export const readConversationSummaries = (body: unknown) => {
  if (!isRecord(body)) return [];
  const values = Array.isArray(body.conversations)
    ? body.conversations
    : Array.isArray(body.items)
      ? body.items
      : [];
  return values.flatMap((value) => {
    if (!isRecord(value)) return [];
    const conversationId = readConversationIdentity(value);
    if (!conversationId) return [];
    return [
      {
        conversationId,
        ...(typeof value.title === "string" ? { title: value.title } : {}),
        ...(typeof value.updatedAt === "string"
          ? { updatedAt: value.updatedAt }
          : {}),
      },
    ];
  });
};

export const persistenceMessageIds = (userMessageId: string) => ({
  userMessageId,
  assistantMessageId: `${userMessageId}:assistant`,
});

const isConversationPart = (value: unknown): value is ConversationPart => {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "text" || value.type === "reasoning") {
    return typeof value.text === "string";
  }
  if (value.type === "source") {
    return (
      typeof value.id === "string" &&
      ((value.sourceType === "url" && typeof value.url === "string") ||
        (value.sourceType === "document" &&
          typeof value.title === "string" &&
          typeof value.mediaType === "string"))
    );
  }
  if (value.type === "data") return typeof value.name === "string";
  if (value.type.startsWith("data-")) return "data" in value;
  if (value.type === "tool-call") return typeof value.toolName === "string";
  if (value.type === "image") return typeof value.image === "string";
  if (value.type === "file") {
    return typeof value.data === "string" && typeof value.mimeType === "string";
  }
  return false;
};

const citationParts = (
  value: unknown,
  messageId: string,
): ConversationSourcePart[] => {
  if (!Array.isArray(value)) return [];
  const parts: ConversationSourcePart[] = [];
  for (const [index, citation] of value.entries()) {
    if (!isRecord(citation)) continue;
    const sourceId =
      typeof citation.sourceId === "string"
        ? citation.sourceId
        : `${messageId}-source-${index}`;
    const title =
      typeof citation.label === "string"
        ? citation.label
        : typeof citation.attribution === "string"
          ? citation.attribution
          : undefined;
    if (typeof citation.uri === "string") {
      parts.push({
        type: "source",
        sourceType: "url",
        id: sourceId,
        url: citation.uri,
        ...(title ? { title } : {}),
      });
      continue;
    }
    parts.push({
      type: "source",
      sourceType: "document",
      id: sourceId,
      title: title ?? sourceId,
      mediaType: "text/plain",
    });
  }
  return parts;
};

export const conversationTextParts = (
  text: string,
): ThreadAssistantMessagePart[] => {
  const parsed = parseObaritoResult(text);
  const parts = formatObaritoMessageParts(text);
  if (!parsed?.ok) return parts;
  return [
    ...parts,
    ...citationParts(parsed.result.citations, parsed.result.id),
  ];
};

const textFromUnknown = (value: unknown) =>
  typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : "";

const messageParts = (
  message: Record<string, unknown>,
  messageId: string,
): ConversationPart[] => {
  const supplied: unknown[] | undefined = Array.isArray(message.parts)
    ? message.parts
    : Array.isArray(message.content)
      ? message.content
      : undefined;
  const parts: ConversationPart[] = supplied?.filter(isConversationPart) ?? [];
  if (parts.length > 0) {
    return [
      ...parts.flatMap<ConversationPart>((part) =>
        part.type === "text" ? conversationTextParts(part.text) : [part],
      ),
      ...citationParts(message.citations, messageId),
    ];
  }
  const text =
    textFromUnknown(message.text) || textFromUnknown(message.content);
  return text
    ? [
        ...conversationTextParts(text),
        ...citationParts(message.citations, messageId),
      ]
    : citationParts(message.citations, messageId);
};

const roleFrom = (message: Record<string, unknown>) => {
  if (
    message.isCreatedByUser === true ||
    message.role === "user" ||
    message.sender === "User"
  ) {
    return "user" as const;
  }
  return "assistant" as const;
};

const messageStatus = (message: Record<string, unknown>) => {
  const raw =
    typeof message.status === "string"
      ? message.status
      : isRecord(message.status) && typeof message.status.type === "string"
        ? message.status.type
        : undefined;
  if (raw === "cancelled") {
    return { type: "incomplete", reason: "cancelled" } as const;
  }
  if (raw === "failed") {
    return { type: "incomplete", reason: "error" } as const;
  }
  return { type: "complete", reason: "stop" } as const;
};

export const readConversationPage = (body: unknown): ConversationPage => {
  if (Array.isArray(body)) return { messages: body };
  if (!isRecord(body)) return { messages: [] };
  const messages = Array.isArray(body.messages)
    ? body.messages
    : Array.isArray(body.items)
      ? body.items
      : Array.isArray(body.data)
        ? body.data
        : [];
  const pagination = isRecord(body.pagination) ? body.pagination : undefined;
  const cursor =
    body.nextCursor ??
    body.after ??
    pagination?.nextCursor ??
    pagination?.after;
  return {
    messages,
    ...(typeof cursor === "string" && cursor ? { nextCursor: cursor } : {}),
  };
};

export const fetchConversationHistory = async (
  conversationId: string,
  loadPage: (path: string) => Promise<unknown>,
) => {
  const result: ConversationHistoryMessage[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const page = readConversationPage(
      await loadPage(
        `/api/conversations/${encodeURIComponent(conversationId)}${query}`,
      ),
    );
    for (const [index, value] of page.messages.entries()) {
      if (!isRecord(value)) continue;
      const messageId =
        [value.messageId, value.id, value._id].find(
          (candidate): candidate is string =>
            typeof candidate === "string" && candidate.length > 0,
        ) ?? `${conversationId}:message:${result.length + index}`;
      const role = roleFrom(value);
      const parts = messageParts(value, messageId);
      if (parts.length === 0) continue;
      const parentId =
        [value.parentMessageId, value.parent_id].find(
          (candidate): candidate is string =>
            typeof candidate === "string" && candidate.length > 0,
        ) ?? null;
      const createdAtValue = value.createdAt ?? value.created_at;
      const createdAt =
        typeof createdAtValue === "string" || typeof createdAtValue === "number"
          ? new Date(createdAtValue)
          : undefined;
      const status = messageStatus(value);
      result.push({
        parentId,
        message: fromThreadMessageLike(
          {
            id: messageId,
            role,
            content: parts,
            ...(role === "assistant" ? { status } : {}),
            ...(createdAt && !Number.isNaN(createdAt.getTime())
              ? { createdAt }
              : {}),
          },
          messageId,
          status,
        ),
      });
    }
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) {
      throw new Error("Conversation pagination repeated a cursor.");
    }
    if (cursor) seen.add(cursor);
  } while (cursor);
  return result;
};

export async function* readConversationStream(
  body: ReadableStream<Uint8Array>,
  abortSignal: AbortSignal,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const abortError = () =>
    new DOMException("The stream was cancelled.", "AbortError");
  let lineBuffer = "";
  let eventData: string[] = [];
  let text = "";
  let eventStream = false;
  let yieldedLength = 0;

  const appendEvent = () => {
    const data = eventData.join("\n").trim();
    eventData = [];
    if (!data || data === "[DONE]") return;
    try {
      const payload = JSON.parse(data) as {
        choices?: Array<{
          delta?: { content?: unknown };
          message?: { content?: unknown };
          text?: unknown;
        }>;
        error?: unknown;
      };
      if (payload.error) return;
      const choice = payload.choices?.[0];
      text +=
        (typeof choice?.delta?.content === "string"
          ? choice.delta.content
          : "") ||
        (typeof choice?.message?.content === "string"
          ? choice.message.content
          : "") ||
        (typeof choice?.text === "string" ? choice.text : "");
    } catch {
      text += data;
    }
  };

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!eventStream && /^(?:data:|event:|id:|retry:|:)/.test(trimmed)) {
      eventStream = true;
    }
    if (!eventStream) {
      text += `${line}\n`;
      return;
    }
    if (!trimmed) {
      appendEvent();
      return;
    }
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).replace(/^\s/, "");
    eventData.push(data);
  };

  const drainLines = (final: boolean) => {
    const lines = lineBuffer.split(/\r?\n/);
    if (final) {
      lineBuffer = "";
    } else {
      lineBuffer = lines.pop() ?? "";
    }
    for (const line of lines) processLine(line);
    if (final && lineBuffer) processLine(lineBuffer);
    if (final && eventData.length > 0) appendEvent();
  };

  const cancelReader = () => {
    void reader.cancel(abortError()).catch(() => {});
  };
  if (abortSignal.aborted) cancelReader();
  abortSignal.addEventListener("abort", cancelReader, { once: true });

  try {
    while (true) {
      if (abortSignal.aborted) throw abortError();
      const { done, value } = await reader.read();
      if (abortSignal.aborted) throw abortError();
      if (done) {
        lineBuffer += decoder.decode();
        drainLines(true);
        if (text && text.length !== yieldedLength) {
          yieldedLength = text.length;
          yield conversationTextParts(text);
        }
        return;
      }
      lineBuffer += decoder.decode(value, { stream: true });
      drainLines(false);
      if (text && text.length !== yieldedLength) {
        yieldedLength = text.length;
        yield conversationTextParts(text);
      }
    }
  } finally {
    abortSignal.removeEventListener("abort", cancelReader);
    reader.releaseLock();
  }
}
