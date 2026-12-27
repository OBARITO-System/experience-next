import { createHash } from "node:crypto";
import { readGenerationStart } from "./generation-protocol.ts";

const PROTOCOL_HEADER = "X-LibreChat-Generation-Protocol";
const PROTOCOL_VERSION = 2;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type GenerationTransportOptions = {
  origin: string;
  session: string;
  endpoint: string;
  model: string;
  text: string;
  conversationId: string;
  parentMessageId: string;
  userMessageId?: string;
  signal?: AbortSignal;
};

const stableUuid = (value: string) => {
  const bytes = createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const stableRequestId = (value: string | undefined) =>
  typeof value === "string" && value.length > 0 && value.length <= 128
    ? value
    : crypto.randomUUID();

export const generationHeaders = (
  origin: string,
  session: string,
  accept = "application/json",
) => ({
  accept,
  "content-type": "application/json",
  cookie: `obarito_session=${session}`,
  origin,
  [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
});

const upstreamErrorCode = async (response: Response) => {
  const detail = await response.text();
  try {
    const body = JSON.parse(detail) as {
      code?: string;
      error?: { code?: string };
    };
    return body.error?.code ?? body.code;
  } catch {
    return;
  }
};

export const requestGenerationStream = async (
  fetcher: typeof fetch,
  options: GenerationTransportOptions,
) => {
  const stableClientId = stableRequestId(options.userMessageId);
  const messageId = UUID_PATTERN.test(stableClientId)
    ? stableClientId
    : stableUuid(`message:${stableClientId}`);
  const responseMessageId = stableUuid(`response:${stableClientId}`);
  const clientRequestId = stableUuid(`request:${stableClientId}`);
  const startUrl = new URL(
    `/api/agents/chat/${encodeURIComponent(options.endpoint)}`,
    options.origin,
  );
  const start = await fetcher(startUrl, {
    method: "POST",
    headers: generationHeaders(options.origin, options.session),
    body: JSON.stringify({
      text: options.text,
      sender: "User",
      isCreatedByUser: true,
      endpoint: options.endpoint,
      model: options.model,
      conversationId: options.conversationId,
      messageId,
      overrideUserMessageId: messageId,
      responseMessageId,
      clientRequestId,
      parentMessageId: options.parentMessageId,
      isContinued: false,
      isTemporary: false,
      generationProtocolVersion: PROTOCOL_VERSION,
    }),
    redirect: "error",
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!start.ok) {
    return {
      kind: "error" as const,
      status: start.status,
      code: (await upstreamErrorCode(start)) ?? "INFERENCE_UNAVAILABLE",
      start,
    };
  }
  const generation = readGenerationStart(
    await start.json().catch(() => undefined),
  );
  if (!generation) {
    return {
      kind: "error" as const,
      status: 502,
      code: "INFERENCE_RESPONSE_INVALID",
      start,
    };
  }
  const streamUrl = new URL(
    `/api/agents/chat/stream/${encodeURIComponent(generation.streamId)}`,
    options.origin,
  );
  streamUrl.searchParams.set(
    "generationCreatedAt",
    String(generation.generationCreatedAt),
  );
  streamUrl.searchParams.set(
    "generationProtocolVersion",
    String(PROTOCOL_VERSION),
  );
  if (generation.status === "resumed")
    streamUrl.searchParams.set("resume", "true");
  const stream = await fetcher(streamUrl, {
    headers: generationHeaders(
      options.origin,
      options.session,
      "text/event-stream",
    ),
    redirect: "error",
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!stream.ok) {
    return {
      kind: "error" as const,
      status: stream.status,
      code: (await upstreamErrorCode(stream)) ?? "INFERENCE_STREAM_UNAVAILABLE",
      start,
      stream,
    };
  }
  if (!stream.body) {
    return {
      kind: "error" as const,
      status: 502,
      code: "INFERENCE_RESPONSE_INVALID",
      start,
      stream,
    };
  }
  return { kind: "stream" as const, generation, start, stream };
};

export const abortGeneration = (
  fetcher: typeof fetch,
  options: {
    origin: string;
    session: string;
    streamId: string;
    conversationId: string;
    generationCreatedAt: number;
  },
) =>
  fetcher(new URL("/api/agents/chat/abort", options.origin), {
    method: "POST",
    headers: generationHeaders(options.origin, options.session),
    body: JSON.stringify({
      streamId: options.streamId,
      conversationId: options.conversationId,
      generationCreatedAt: options.generationCreatedAt,
      generationProtocolVersion: PROTOCOL_VERSION,
    }),
    redirect: "error",
  });
