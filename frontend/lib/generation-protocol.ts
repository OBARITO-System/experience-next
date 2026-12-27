export type ConversationLink = {
  conversationId: string;
  streamId: string;
  generationCreatedAt: number;
  responseMessageId: string;
  parentMessageId?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isIdentity = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value);

export const readConversationLinkPayload = (
  value: unknown,
): ConversationLink | undefined => {
  if (!isRecord(value)) return;
  const conversationId = value.conversationId;
  const streamId = value.streamId;
  const generationCreatedAt = value.generationCreatedAt;
  const responseMessageId = value.responseMessageId;
  const parentMessageId = value.parentMessageId;
  if (
    !isIdentity(conversationId) ||
    !isIdentity(streamId) ||
    typeof generationCreatedAt !== "number" ||
    !Number.isSafeInteger(generationCreatedAt) ||
    generationCreatedAt < 0 ||
    typeof responseMessageId !== "string" ||
    responseMessageId.length === 0 ||
    responseMessageId.length > 128 ||
    (parentMessageId !== undefined && !isIdentity(parentMessageId))
  ) {
    return;
  }
  return {
    conversationId,
    streamId,
    generationCreatedAt,
    responseMessageId,
    ...(typeof parentMessageId === "string" ? { parentMessageId } : {}),
  };
};

export const readGenerationStart = (body: unknown) => {
  const link = readConversationLinkPayload(body);
  if (
    !isRecord(body) ||
    link === undefined ||
    (body.status !== "started" && body.status !== "resumed") ||
    body.generationProtocolVersion !== 2
  ) {
    return;
  }
  return { ...link, status: body.status as "started" | "resumed" };
};

export const readGenerationStartHeaders = (headers: Headers) =>
  readGenerationStart({
    status: "started",
    conversationId: headers.get("x-obarito-conversation-id"),
    streamId: headers.get("x-obarito-stream-id"),
    generationCreatedAt: Number(headers.get("x-obarito-generation-created-at")),
    responseMessageId: headers.get("x-obarito-response-message-id"),
    generationProtocolVersion: 2,
  });
