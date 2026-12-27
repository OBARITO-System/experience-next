export type LiveKitCredentials = {
  url: string;
  token: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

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
  fetcher: Fetcher = fetch,
): Promise<LiveKitCredentials> => {
  const response = await fetcher("/api/platform/voice/token", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: "{}",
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
