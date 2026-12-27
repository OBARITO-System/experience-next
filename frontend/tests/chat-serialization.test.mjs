import assert from "node:assert/strict";
import test from "node:test";

const message = ({
  role = "user",
  content = [],
  attachments = [],
  status = { type: "complete", reason: "stop" },
} = {}) => ({
  id: crypto.randomUUID(),
  createdAt: new Date(0),
  role,
  content,
  ...(role === "user" ? { attachments } : {}),
  ...(role === "assistant" ? { status } : {}),
  metadata: { custom: {} },
});

test("text-only turns keep their existing serialization", async () => {
  const { serializeThreadMessages } =
    await import("../lib/conversation-context.ts");

  assert.deepEqual(
    serializeThreadMessages([
      message({ content: [{ type: "text", text: "Hello" }] }),
      message({
        role: "assistant",
        content: [{ type: "text", text: "Hi" }],
      }),
    ]),
    [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi" },
    ],
  );
});

test("a text attachment is included in the same user request", async () => {
  const { serializeThreadMessages } =
    await import("../lib/conversation-context.ts");
  const attachment = {
    content: [
      { type: "text", text: '<attachment name="notes.txt">\nA\n</attachment>' },
    ],
  };

  assert.deepEqual(
    serializeThreadMessages([
      message({
        content: [{ type: "text", text: "Summarize this" }],
        attachments: [attachment],
      }),
    ]),
    [
      {
        role: "user",
        content:
          'Summarize this\n<attachment name="notes.txt">\nA\n</attachment>',
      },
    ],
  );
});

test("multiple text attachments keep selection order", async () => {
  const { serializeThreadMessages } =
    await import("../lib/conversation-context.ts");

  assert.deepEqual(
    serializeThreadMessages([
      message({
        content: [{ type: "text", text: "Compare" }],
        attachments: [
          {
            content: [
              {
                type: "text",
                text: '<attachment name="first.txt">\nFirst\n</attachment>',
              },
            ],
          },
          {
            content: [
              {
                type: "text",
                text: '<attachment name="second.txt">\nSecond\n</attachment>',
              },
            ],
          },
        ],
      }),
    ]),
    [
      {
        role: "user",
        content:
          'Compare\n<attachment name="first.txt">\nFirst\n</attachment>\n<attachment name="second.txt">\nSecond\n</attachment>',
      },
    ],
  );
});

test("attachment-only user turns are preserved", async () => {
  const { serializeThreadMessages } =
    await import("../lib/conversation-context.ts");

  assert.deepEqual(
    serializeThreadMessages([
      message({
        attachments: [
          {
            content: [
              {
                type: "text",
                text: '<attachment name="alone.txt">\nOnly file\n</attachment>',
              },
            ],
          },
        ],
      }),
    ]),
    [
      {
        role: "user",
        content: '<attachment name="alone.txt">\nOnly file\n</attachment>',
      },
    ],
  );
});

test("entirely empty turns are rejected", async () => {
  const { serializeThreadMessages } =
    await import("../lib/conversation-context.ts");

  assert.throws(
    () =>
      serializeThreadMessages([
        message({ content: [{ type: "text", text: "Earlier turn" }] }),
        message({
          content: [{ type: "text", text: "   " }],
          attachments: [{ content: [] }],
        }),
      ]),
    /empty/i,
  );
});

test("non-text parts are neither mutated nor serialized as malformed text", async () => {
  const { serializeThreadMessages } =
    await import("../lib/conversation-context.ts");
  const imagePart = {
    type: "image",
    image: "data:image/png;base64,AA==",
    filename: "image.png",
  };
  const filePart = {
    type: "file",
    data: "https://example.com/file.pdf",
    mimeType: "application/pdf",
    filename: "file.pdf",
    sourceType: "url",
  };
  const input = message({
    content: [{ type: "text", text: "Review" }, imagePart, filePart],
    attachments: [{ content: [imagePart] }],
  });
  const before = structuredClone(input);

  assert.deepEqual(serializeThreadMessages([input]), [
    { role: "user", content: "Review" },
  ]);
  assert.deepEqual(input, before);
});

test("upstream chat failures are converted to safe retryable messages", async () => {
  const { publicChatError } = await import("../lib/chat-error.ts");
  const secret = "postgres://operator:secret@internal.invalid/chat";

  assert.equal(
    publicChatError(401, { error: { code: "PLATFORM_SESSION_REQUIRED" } }),
    "Sign in to continue this conversation.",
  );
  assert.equal(
    publicChatError(503, {
      error: { code: "INFERENCE_UNAVAILABLE", detail: secret },
    }),
    "OBARITO is temporarily unavailable. Try again.",
  );
  assert.doesNotMatch(
    publicChatError(502, {
      error: { code: "INFERENCE_FAILED", detail: secret },
    }),
    /postgres|secret|internal/i,
  );
});
