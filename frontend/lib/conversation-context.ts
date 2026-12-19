export type ConversationContextMessage = {
  role: "system" | "user" | "assistant";
  content: string;
  status?: string;
};

const ERROR_ONLY =
  /^(?:OBARITO Intelligence unavailable|INVALID_REQUEST|INVALID_INFERENCE_REQUEST|INFERENCE_UNAVAILABLE|INFERENCE_RECOVERY_FAILED|PLATFORM_SESSION_REQUIRED|error|failed|cancelled)[^\n]*$/i;

export function sanitizeConversationMessages(
  messages: readonly ConversationContextMessage[],
  maxContextChars = 40000,
) {
  const kept = messages
    .slice(-200)
    .filter((message) => ["system", "user", "assistant"].includes(message.role))
    .filter((message) => message.status !== "failed")
    .filter((message) => message.status !== "cancelled")
    .filter((message) => message.content.trim().length > 0)
    .filter(
      (message) =>
        message.role !== "assistant" ||
        !ERROR_ONLY.test(message.content.trim()),
    )
    .map((message) => ({
      role: message.role,
      content: message.content.trim(),
    }));

  while (JSON.stringify(kept).length > maxContextChars && kept.length > 1) {
    kept.shift();
  }
  return kept;
}
