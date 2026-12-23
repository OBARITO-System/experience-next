import type { ThreadMessage } from "@assistant-ui/react";
import { isObaritoResult, renderObaritoResult } from "./obarito-result.ts";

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

export type ChatRequestMessage = {
  role: "user" | "assistant";
  content: string;
};

export class EmptyChatTurnError extends Error {
  constructor() {
    super("Cannot serialize an empty chat turn.");
    this.name = "EmptyChatTurnError";
  }
}

export const serializeThreadMessages = (
  messages: readonly ThreadMessage[],
): ChatRequestMessage[] => {
  const latest = messages.at(-1);
  if (
    !latest ||
    (latest.role === "user" &&
      ![
        ...latest.content
          .filter((part) => part.type === "text")
          .map((part) => part.text),
        ...latest.attachments.flatMap((attachment) =>
          attachment.content
            .filter((part) => part.type === "text")
            .map((part) => part.text),
        ),
      ].some((text) => text.trim()))
  ) {
    throw new EmptyChatTurnError();
  }

  const serialized = sanitizeConversationMessages(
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
          .map((part) => {
            if (part.type === "text") return part.text;
            if (
              part.type === "data" &&
              part.name === "obarito-result" &&
              isObaritoResult(part.data)
            ) {
              return renderObaritoResult(part.data);
            }
            return "";
          })
          .join("")
          .replace(/OBARITO Intelligence unavailable[^\n]*(?:\n|$)/gi, "")
          .trim();
        const attachmentText =
          message.role === "user"
            ? message.attachments
                .flatMap((attachment) => attachment.content)
                .filter((part) => part.type === "text")
                .map((part) => part.text)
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
        return content.trim()
          ? [{ role: message.role as "user" | "assistant", content }]
          : [];
      }),
  ).filter(
    (message): message is ChatRequestMessage => message.role !== "system",
  );

  if (!serialized.some((message) => message.role === "user")) {
    throw new EmptyChatTurnError();
  }
  return serialized;
};
