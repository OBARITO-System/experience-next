import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const marker = (value) =>
  `<!--OBARITO_RESULT:${Buffer.from(JSON.stringify(value), "utf8").toString(
    "base64url",
  )}-->`;

const completeResult = (overrides = {}) => ({
  schemaVersion: 1,
  kind: "text",
  id: "result-1",
  content: "Safe text",
  status: "completed",
  ...overrides,
});

test("Golf is the assistant name, not the user's name", async () => {
  const { resolveObaritoIdentity, assistantWelcome } =
    await import("../lib/identity.ts");
  const identity = resolveObaritoIdentity({
    assistantName: "Golf",
    userName: "Abrarul Hasan",
  });
  assert.equal(identity.platformName, "OBARITO");
  assert.equal(identity.assistantName, "Golf");
  assert.equal(identity.userName, "Abrarul Hasan");
  assert.equal(
    assistantWelcome(identity),
    "Golf is ready. What would you like to explore?",
  );
});

test("OBARITO result markers are decoded and raw markers are removed", async () => {
  const { parseObaritoResult, formatObaritoMessageParts } =
    await import("../lib/obarito-result.ts");
  const parsed = parseObaritoResult(`Before\n${marker(completeResult())}`);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.prefix, "Before");
  assert.equal(parsed.result.content, "Safe text");
  assert.deepEqual(
    formatObaritoMessageParts(`Before\n${marker(completeResult())}`),
    [
      { type: "text", text: "Before" },
      {
        type: "data",
        name: "obarito-result",
        data: completeResult(),
      },
    ],
  );
});

test("unknown result discriminators are rejected and removed", async () => {
  const { parseObaritoResult, formatObaritoContent } =
    await import("../lib/obarito-result.ts");
  const marked = `Visible ${marker(completeResult({ kind: "script" }))}`;

  assert.deepEqual(parseObaritoResult(marked), {
    ok: false,
    error: "malformed",
  });
  assert.equal(formatObaritoContent(marked), "Visible");
});

test("executable result and action fields are rejected", async () => {
  const { isObaritoResult } = await import("../lib/obarito-result.ts");

  assert.equal(
    isObaritoResult(
      completeResult({
        html: '<img src=x onerror="alert(1)">',
      }),
    ),
    false,
  );
  assert.equal(
    isObaritoResult(
      completeResult({
        actions: [
          {
            capability: "publish",
            version: 1,
            pendingApproval: true,
            onClick: "publish()",
          },
        ],
      }),
    ),
    false,
  );
  assert.equal(
    isObaritoResult(
      completeResult({
        kind: "table",
        content: {
          columns: ["Value"],
          rows: [[{ html: "<script>run()</script>" }]],
        },
      }),
    ),
    false,
  );
});

test("malformed and executable citations are rejected", async () => {
  const { isObaritoResult } = await import("../lib/obarito-result.ts");

  assert.equal(
    isObaritoResult(completeResult({ citations: [{ sourceId: "source" }] })),
    false,
  );
  assert.equal(
    isObaritoResult(
      completeResult({
        citations: [
          {
            sourceId: "source",
            revisionId: "revision",
            uri: "javascript:alert(1)",
          },
        ],
      }),
    ),
    false,
  );
});

test("safe list table and document results render as escaped structures", async () => {
  const { ObaritoResultView } =
    await import("../lib/obarito-result-renderer.ts");

  const list = renderToStaticMarkup(
    createElement(ObaritoResultView, {
      data: completeResult({
        kind: "list",
        content: ["One", "<script>alert(1)</script>"],
      }),
    }),
  );
  assert.match(list, /aria-label="Result list"/);
  assert.match(list, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(list, /<script>/);

  const table = renderToStaticMarkup(
    createElement(ObaritoResultView, {
      data: completeResult({
        kind: "table",
        content: { columns: ["Name"], rows: [["Safe"]] },
      }),
    }),
  );
  assert.match(table, /aria-label="Result table"/);
  assert.match(table, /scope="col"/);
  assert.match(table, />Safe<\/td>/);

  const document = renderToStaticMarkup(
    createElement(ObaritoResultView, {
      data: completeResult({
        kind: "document",
        content: "A safe document.",
      }),
    }),
  );
  assert.match(document, /aria-label="Document result"/);
  assert.match(document, /A safe document\./);
});

test("unsupported actions remain disabled descriptors", async () => {
  const { ObaritoResultView } =
    await import("../lib/obarito-result-renderer.ts");
  const html = renderToStaticMarkup(
    createElement(ObaritoResultView, {
      data: completeResult({
        kind: "approval",
        content: "Review requested.",
        actions: [
          {
            capability: "delete-all",
            version: "1",
            pendingApproval: true,
            label: "Delete everything",
          },
        ],
      }),
    }),
  );

  assert.match(html, /disabled=""/);
  assert.match(html, /aria-label="Delete everything is unavailable"/);
  assert.doesNotMatch(html, /onclick=|href=|formaction=/i);
});

test("citations retain accessible keyboard-safe links and valid text display", async () => {
  const { ObaritoResultView } =
    await import("../lib/obarito-result-renderer.ts");
  const { formatObaritoContent } = await import("../lib/obarito-result.ts");
  const result = completeResult({
    citations: [
      {
        sourceId: "source-1",
        revisionId: "revision-1",
        label: "Evidence",
        uri: "https://example.com/evidence",
      },
    ],
  });
  const html = renderToStaticMarkup(
    createElement(ObaritoResultView, { data: result }),
  );

  assert.match(html, />Safe text<\/p>/);
  assert.match(html, /aria-label="Sources"/);
  assert.match(
    html,
    /href="https:\/\/example\.com\/evidence" target="_blank" rel="noopener noreferrer" aria-label="Open source: Evidence"/,
  );
  assert.equal(
    formatObaritoContent(marker(result)),
    "Safe text\n\n**Sources**\n- [Evidence](<https://example.com/evidence>)",
  );
});

test("failed assistant turns and tulip history do not contaminate new arithmetic context", async () => {
  const { sanitizeConversationMessages } =
    await import("../lib/conversation-context.ts");
  const messages = sanitizeConversationMessages([
    { role: "user", content: "The code word is tulip." },
    { role: "assistant", content: "Remembered tulip.", status: "completed" },
    { role: "assistant", content: "", status: "failed" },
    { role: "user", content: "What is 7 plus 5?" },
  ]);
  assert.deepEqual(messages, [
    { role: "user", content: "The code word is tulip." },
    { role: "assistant", content: "Remembered tulip." },
    { role: "user", content: "What is 7 plus 5?" },
  ]);
});

test("502 INFERENCE_FAILED falls back while unrelated 502 errors do not", async () => {
  const { shouldFallbackToNonStreaming } =
    await import("../lib/chat-fallback.ts");

  let fallbackCalls = 0;
  const streamAttempt = async () => {
    return { status: 502, code: "INFERENCE_FAILED" };
  };
  const initial = await streamAttempt();
  if (shouldFallbackToNonStreaming(initial.status, initial.code)) {
    fallbackCalls += 1;
  }
  assert.equal(fallbackCalls, 1);

  fallbackCalls = 0;
  const unrelated = await (async () => ({
    status: 502,
    code: "UPSTREAM_TIMEOUT",
  }))();
  if (shouldFallbackToNonStreaming(unrelated.status, unrelated.code)) {
    fallbackCalls += 1;
  }
  assert.equal(fallbackCalls, 0);
});

test("reopened follow-ups reuse the stable conversation identity", async () => {
  const { createConversationChatPayload } =
    await import("../lib/conversation-engine.ts");
  const messages = [{ role: "user", content: "Continue there" }];

  assert.deepEqual(
    createConversationChatPayload(messages, "conversation-42", "user-9"),
    {
      messages,
      conversationId: "conversation-42",
      userMessageId: "user-9",
    },
  );
  assert.equal(
    createConversationChatPayload(messages, undefined, "user-10")
      .conversationId,
    undefined,
  );
  assert.equal(
    "guest" in
      createConversationChatPayload(messages, "conversation-42", "user-9"),
    false,
  );
});

test("retries derive the same server message ids", async () => {
  const { persistenceMessageIds } =
    await import("../lib/conversation-engine.ts");
  assert.deepEqual(
    persistenceMessageIds("user-message-1"),
    persistenceMessageIds("user-message-1"),
  );
  assert.deepEqual(persistenceMessageIds("user-message-1"), {
    userMessageId: "user-message-1",
    assistantMessageId: "user-message-1:assistant",
  });
});

test("guest and authenticated conversation stores cannot share identity", async () => {
  const { conversationIdentityScope, conversationStoreKey } =
    await import("../lib/conversation-engine.ts");
  const guest = conversationStoreKey(
    conversationIdentityScope({ id: "account-1", obaritoKind: "guest" }),
  );
  const authenticated = conversationStoreKey(
    conversationIdentityScope({ id: "account-1" }),
  );
  assert.notEqual(guest, authenticated);
});

test("paged history preserves server order and structured citations", async () => {
  const { fetchConversationHistory } =
    await import("../lib/conversation-engine.ts");
  const result = {
    schemaVersion: 1,
    kind: "text",
    id: "result-1",
    content: "Structured answer",
    citations: [
      {
        sourceId: "source-1",
        revisionId: "revision-1",
        uri: "https://example.test/source",
        label: "Source",
      },
    ],
    status: "completed",
  };
  const marker = Buffer.from(JSON.stringify(result), "utf8").toString(
    "base64url",
  );
  const paths = [];
  const pages = new Map([
    [
      "/api/conversations/conversation-1",
      {
        messages: [
          {
            messageId: "user-1",
            role: "user",
            text: "First",
          },
        ],
        nextCursor: "page-2",
      },
    ],
    [
      "/api/conversations/conversation-1?cursor=page-2",
      {
        items: [
          {
            messageId: "assistant-1",
            parentMessageId: "user-1",
            role: "assistant",
            parts: [
              {
                type: "text",
                text: `Answer\n<!--OBARITO_RESULT:${marker}-->`,
              },
            ],
          },
        ],
      },
    ],
  ]);
  const history = await fetchConversationHistory("conversation-1", (path) => {
    paths.push(path);
    return pages.get(path);
  });

  assert.deepEqual(paths, [
    "/api/conversations/conversation-1",
    "/api/conversations/conversation-1?cursor=page-2",
  ]);
  assert.deepEqual(
    history.map((item) => item.message.id),
    ["user-1", "assistant-1"],
  );
  assert.equal(history[1].parentId, "user-1");
  assert.equal(
    history[1].message.content.some(
      (part) => part.type === "data" && part.name === "obarito-result",
    ),
    true,
  );
  assert.equal(
    history[1].message.content.some(
      (part) =>
        part.type === "source" &&
        part.sourceType === "url" &&
        part.url === "https://example.test/source",
    ),
    true,
  );
});

test("cancelled streams fail recovery state instead of yielding success", async () => {
  const { readConversationStream } =
    await import("../lib/conversation-engine.ts");
  const controller = new AbortController();
  controller.abort();
  const stream = new ReadableStream({
    start(value) {
      value.enqueue(
        new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"partial"}}]}\\n\\n',
        ),
      );
    },
  });

  await assert.rejects(
    async () => {
      for await (const unused of readConversationStream(
        stream,
        controller.signal,
      )) {
        assert.fail(`unexpected completed stream update: ${unused}`);
      }
    },
    (error) => error instanceof DOMException && error.name === "AbortError",
  );
});

test("SSE control fields are never rendered as assistant text", async () => {
  const { readConversationStream } =
    await import("../lib/conversation-engine.ts");
  const stream = new ReadableStream({
    start(value) {
      value.enqueue(
        new TextEncoder().encode(
          'event: message\r\nid: event-1\r\nretry: 1000\r\ndata: {"choices":[{"delta":{"content":"Visible"}}]}\r\n\r\ndata: [DONE]\r\n\r\n',
        ),
      );
      value.close();
    },
  });
  const updates = [];

  for await (const content of readConversationStream(
    stream,
    new AbortController().signal,
  )) {
    updates.push(content);
  }

  assert.deepEqual(updates.at(-1), [
    {
      type: "text",
      text: "Visible",
    },
  ]);
});

test(
  "aborting a stalled stream rejects and releases the pending reader",
  { timeout: 250 },
  async () => {
    const { readConversationStream } =
      await import("../lib/conversation-engine.ts");
    const controller = new AbortController();
    const stream = new ReadableStream();
    const pending = readConversationStream(stream, controller.signal)
      .next()
      .then(
        () => assert.fail("unexpected completed stream update"),
        (error) => error,
      );

    controller.abort();

    const error = await pending;
    assert.equal(error instanceof DOMException, true);
    assert.equal(error.name, "AbortError");
  },
);

test("Experience-next uses root paths with preview compatibility redirects", async () => {
  const [nextConfig, assistant] = await Promise.all([
    readFile(new URL("../next.config.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/assistant.tsx", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(nextConfig, /\bbasePath\s*:/);
  assert.match(nextConfig, /source:\s*"\/preview-next"/);
  assert.match(nextConfig, /destination:\s*"\/"/);
  assert.doesNotMatch(assistant, /`\/preview-next\$\{path\}`/);
  assert.match(
    assistant,
    /const apiUrl = \(path: string\) => \{\s*return path;\s*\}/,
  );
});
