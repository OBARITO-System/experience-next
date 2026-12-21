import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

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
  const { parseObaritoResult, formatObaritoContent } =
    await import("../lib/obarito-result.ts");
  const result = {
    schemaVersion: 1,
    kind: "text",
    id: "result-1",
    content: "Safe text",
    status: "completed",
  };
  const encoded = Buffer.from(JSON.stringify(result), "utf8").toString(
    "base64url",
  );
  const parsed = parseObaritoResult(`Before\n<!--OBARITO_RESULT:${encoded}-->`);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.prefix, "Before");
  assert.equal(parsed.result.content, "Safe text");
  assert.equal(
    formatObaritoContent(`Before\n<!--OBARITO_RESULT:${encoded}-->`),
    "Before\n\nSafe text",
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
