"use client";

import {
  AssistantRuntimeProvider,
  type ChatModelAdapter,
  type ThreadMessage,
  useLocalRuntime,
} from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const toMessages = (messages: readonly ThreadMessage[]) =>
  messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role,
      text: message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join(""),
    }));

const obaritoAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal }) {
    const apiUrl = process.env.NEXT_PUBLIC_OBARITO_CHAT_API_URL;
    if (!apiUrl) {
      throw new Error(
        "NEXT_PUBLIC_OBARITO_CHAT_API_URL is not configured.",
      );
    }

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: toMessages(messages) }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`OBARITO backend error: ${response.status}`);
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      text += value;
      yield { content: [{ type: "text", text }] };
    }
  },
};

export const Assistant = () => {
  const runtime = useLocalRuntime(obaritoAdapter);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="h-dvh">
        <Thread />
      </div>
    </AssistantRuntimeProvider>
  );
};
