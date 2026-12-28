export type LiveKitCredentials = {
  url: string;
  token: string;
};

export type LiveKitVoiceTarget = {
  conversationId: string;
  generationCreatedAt: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const validateVoiceTarget = (value: LiveKitVoiceTarget): LiveKitVoiceTarget => {
  if (
    typeof value.conversationId !== "string" ||
    !/^[A-Za-z0-9._:-]{1,128}$/.test(value.conversationId) ||
    !Number.isSafeInteger(value.generationCreatedAt) ||
    value.generationCreatedAt < 0
  ) {
    throw new Error("A valid active conversation generation is required.");
  }
  return {
    conversationId: value.conversationId,
    generationCreatedAt: value.generationCreatedAt,
  };
};

export const validateLiveKitCredentials = (
  value: unknown,
): LiveKitCredentials => {
  if (!isRecord(value)) {
    throw new Error("The voice service returned invalid credentials.");
  }
  if (typeof value.url !== "string" || typeof value.token !== "string") {
    throw new Error("The voice service returned invalid credentials.");
  }
  const url = new URL(value.url);
  if (!["ws:", "wss:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("The voice service returned an invalid URL.");
  }
  const token = value.token.trim();
  if (!token || token.length > 16_384) {
    throw new Error("The voice service returned an invalid token.");
  }
  return { url: value.url.trim(), token };
};

type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export const requestLiveKitCredentials = async (
  target: LiveKitVoiceTarget,
  fetcher: Fetcher = fetch,
): Promise<LiveKitCredentials> => {
  const validatedTarget = validateVoiceTarget(target);
  const response = await fetcher("/api/platform/voice/token", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      ...validatedTarget,
      captureConsent: true,
      textFallbackConsent: false,
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Voice is unavailable. Try again later.");
  }
  try {
    return validateLiveKitCredentials(await response.json());
  } catch {
    throw new Error("The voice service returned invalid credentials.");
  }
};
