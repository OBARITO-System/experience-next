import type { LiveKitVoiceTarget } from "./voice-credentials.ts";

export type VoiceSessionReadiness = {
  status: string;
  room: string;
  workerIdentity: string;
  dispatchAccepted: boolean;
  roomJoined: boolean;
  sttReady: boolean;
  ttsReady: boolean;
  modelReady: boolean;
  heartbeatFresh: boolean;
  heartbeatAt?: number;
};

export type VoiceSessionState = {
  schemaVersion: 1;
  sessionId: string;
  conversationId: string;
  generationCreatedAt: number;
  status: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  readiness: VoiceSessionReadiness;
};

type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isIdentity = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value);

const voiceSessionPath = (target: LiveKitVoiceTarget) =>
  `/api/obarito/v1/voice/sessions/${encodeURIComponent(target.conversationId)}/${target.generationCreatedAt}`;

const readBase = (value: unknown, target: LiveKitVoiceTarget) => {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    !isIdentity(value.sessionId) ||
    value.conversationId !== target.conversationId ||
    value.generationCreatedAt !== target.generationCreatedAt ||
    typeof value.status !== "string" ||
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    return;
  }
  return value;
};

export class VoiceSessionRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Voice session request failed (${code}).`);
    this.status = status;
    this.code = code;
  }
}

const throwResponseError = async (response: Response): Promise<never> => {
  let code = "VOICE_REQUEST_FAILED";
  try {
    const body: unknown = await response.json();
    if (
      isRecord(body) &&
      isRecord(body.error) &&
      typeof body.error.code === "string"
    ) {
      code = body.error.code;
    }
  } catch {}
  throw new VoiceSessionRequestError(response.status, code);
};

export const dispatchVoiceSession = async (
  target: LiveKitVoiceTarget,
  fetcher: Fetcher = fetch,
) => {
  const response = await fetcher(`${voiceSessionPath(target)}/dispatch`, {
    method: "POST",
  });
  if (!response.ok) return throwResponseError(response);
  const body: unknown = await response.json();
  const base = readBase(body, target);
  if (!base || !isRecord(body) || body.dispatchStatus !== "accepted") {
    throw new VoiceSessionRequestError(
      response.status,
      "VOICE_RESPONSE_INVALID",
    );
  }
  return base;
};

export const readVoiceSession = async (
  target: LiveKitVoiceTarget,
  fetcher: Fetcher = fetch,
): Promise<VoiceSessionState> => {
  const response = await fetcher(voiceSessionPath(target), {
    headers: { accept: "application/json" },
  });
  if (!response.ok) return throwResponseError(response);
  const body: unknown = await response.json();
  const base = readBase(body, target);
  const readiness = isRecord(body)
    ? isRecord(body.readiness)
      ? body.readiness
      : undefined
    : undefined;
  if (
    !base ||
    !readiness ||
    typeof readiness.status !== "string" ||
    typeof readiness.room !== "string" ||
    typeof readiness.workerIdentity !== "string" ||
    typeof readiness.dispatchAccepted !== "boolean" ||
    typeof readiness.roomJoined !== "boolean" ||
    typeof readiness.sttReady !== "boolean" ||
    typeof readiness.ttsReady !== "boolean" ||
    typeof readiness.modelReady !== "boolean" ||
    typeof readiness.heartbeatFresh !== "boolean" ||
    (readiness.heartbeatAt !== undefined &&
      (typeof readiness.heartbeatAt !== "number" ||
        !Number.isSafeInteger(readiness.heartbeatAt)))
  ) {
    throw new VoiceSessionRequestError(
      response.status,
      "VOICE_RESPONSE_INVALID",
    );
  }
  return {
    schemaVersion: 1,
    sessionId: base.sessionId as string,
    conversationId: target.conversationId,
    generationCreatedAt: target.generationCreatedAt,
    status: base.status as string,
    revision: base.revision as number,
    createdAt: base.createdAt as string,
    updatedAt: base.updatedAt as string,
    readiness: {
      status: readiness.status,
      room: readiness.room,
      workerIdentity: readiness.workerIdentity,
      dispatchAccepted: readiness.dispatchAccepted,
      roomJoined: readiness.roomJoined,
      sttReady: readiness.sttReady,
      ttsReady: readiness.ttsReady,
      modelReady: readiness.modelReady,
      heartbeatFresh: readiness.heartbeatFresh,
      ...(typeof readiness.heartbeatAt === "number"
        ? { heartbeatAt: readiness.heartbeatAt }
        : {}),
    },
  };
};

export const isVoiceSessionAudioReady = (state: VoiceSessionState) =>
  state.readiness.dispatchAccepted &&
  state.readiness.roomJoined &&
  state.readiness.sttReady &&
  state.readiness.ttsReady &&
  state.readiness.modelReady &&
  state.readiness.heartbeatFresh;

export const stopVoiceSession = async (
  target: LiveKitVoiceTarget,
  fetcher: Fetcher = fetch,
) => {
  const response = await fetcher(`${voiceSessionPath(target)}/stop`, {
    method: "POST",
  });
  if (!response.ok) return throwResponseError(response);
  const body: unknown = await response.json();
  const base = readBase(body, target);
  if (
    !base ||
    base.status !== "stopped" ||
    !isRecord(body) ||
    body.generationStopped !== true
  ) {
    throw new VoiceSessionRequestError(
      response.status,
      "VOICE_RESPONSE_INVALID",
    );
  }
  return base;
};
