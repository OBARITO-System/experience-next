import assert from "node:assert/strict";
import test from "node:test";

const { abortGeneration, requestGenerationStream } =
  await import("../lib/generation-transport.ts");

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

test("generation transport ACKs before opening the fenced SSE stream", async () => {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.pathname === "/api/agents/chat/OBARITO") {
      return json({
        status: "started",
        streamId: "conversation-42",
        conversationId: "conversation-42",
        generationCreatedAt: 1000,
        responseMessageId: "00000000-0000-4000-8000-000000000002",
        generationProtocolVersion: 2,
      });
    }
    if (url.pathname === "/api/agents/chat/stream/conversation-42") {
      return new Response(
        'data: {"event":"on_message_delta","data":{"delta":{"content":{"type":"text","text":"Hello"}}}}\n\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const result = await requestGenerationStream(fetcher, {
    origin: "https://experience.example.test",
    session: "session-token-1234567890",
    endpoint: "OBARITO",
    model: "obarito-test",
    text: "Hello",
    conversationId: "new",
    parentMessageId: "00000000-0000-0000-0000-000000000000",
    userMessageId: "00000000-0000-4000-8000-000000000001",
  });

  assert.equal(result.kind, "stream");
  assert.equal(result.generation.conversationId, "conversation-42");
  assert.equal(
    await result.stream.text(),
    'data: {"event":"on_message_delta","data":{"delta":{"content":{"type":"text","text":"Hello"}}}}\n\n',
  );
  assert.deepEqual(
    calls.map((call) => call.url.pathname),
    ["/api/agents/chat/OBARITO", "/api/agents/chat/stream/conversation-42"],
  );
  const start = calls[0];
  assert.equal(start.init.headers["X-LibreChat-Generation-Protocol"], "2");
  const payload = JSON.parse(start.init.body);
  assert.equal(payload.conversationId, "new");
  assert.equal(payload.parentMessageId, "00000000-0000-0000-0000-000000000000");
  assert.match(payload.messageId, /^[0-9a-f-]{36}$/);
  assert.match(payload.responseMessageId, /^[0-9a-f-]{36}$/);
  assert.match(payload.clientRequestId, /^[0-9a-f-]{36}$/);
  assert.equal(payload.overrideUserMessageId, payload.messageId);
  assert.equal(payload.sender, "User");
  assert.equal(payload.isCreatedByUser, true);
  assert.equal(payload.generationProtocolVersion, 2);
  assert.equal(calls[1].url.searchParams.get("generationCreatedAt"), "1000");
  assert.equal(calls[1].url.searchParams.get("generationProtocolVersion"), "2");
  assert.equal(calls[1].url.searchParams.has("resume"), false);
});

test("generation transport preserves canonical continuation and cancel identities", async () => {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.pathname === "/api/agents/chat/OBARITO") {
      return json({
        status: "resumed",
        streamId: "conversation-42",
        conversationId: "conversation-42",
        generationCreatedAt: 2000,
        responseMessageId: "response-2",
        generationProtocolVersion: 2,
      });
    }
    if (url.pathname === "/api/agents/chat/stream/conversation-42") {
      return new Response("data: [DONE]\n\n", {
        headers: { "content-type": "text/event-stream" },
      });
    }
    return json({ success: true });
  };

  const result = await requestGenerationStream(fetcher, {
    origin: "https://experience.example.test",
    session: "session-token-1234567890",
    endpoint: "OBARITO",
    model: "model",
    text: "Continue",
    conversationId: "conversation-42",
    parentMessageId: "response-1",
    userMessageId: "local-user-message-2",
  });
  assert.equal(result.kind, "stream");
  const continuation = JSON.parse(calls[0].init.body);
  assert.equal(continuation.conversationId, "conversation-42");
  assert.equal(continuation.parentMessageId, "response-1");
  assert.equal(calls[1].url.searchParams.get("resume"), "true");

  const response = await abortGeneration(fetcher, {
    origin: "https://experience.example.test",
    session: "session-token-1234567890",
    streamId: "conversation-42",
    conversationId: "conversation-42",
    generationCreatedAt: 2000,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(calls.at(-1).init.body), {
    streamId: "conversation-42",
    conversationId: "conversation-42",
    generationCreatedAt: 2000,
    generationProtocolVersion: 2,
  });
});
