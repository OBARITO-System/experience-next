const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const errorCode = (body: unknown) => {
  if (!isRecord(body)) return;
  if (typeof body.code === "string") return body.code;
  if (!isRecord(body.error) || typeof body.error.code !== "string") return;
  return body.error.code;
};

export const publicChatError = (status: number, body?: unknown) => {
  const code = errorCode(body);
  if (status === 401 || code === "PLATFORM_SESSION_REQUIRED") {
    return "Sign in to continue this conversation.";
  }
  if (status === 403) {
    return "This conversation is not available for the current account.";
  }
  if (status === 429) {
    return "OBARITO is busy. Wait a moment and try again.";
  }
  if (status === 400 || code === "INVALID_REQUEST") {
    return "The message could not be sent. Try editing it and sending again.";
  }
  return "OBARITO is temporarily unavailable. Try again.";
};
