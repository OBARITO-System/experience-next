import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Simple Mode renders only the brand, voice control and conversation surface", async () => {
  const assistant = await readFile(
    new URL("../app/assistant.tsx", import.meta.url),
    "utf8",
  );
  const simpleStart = assistant.indexOf('{presentation === "simple" ? (');
  const conversationStart = assistant.indexOf(") : (", simpleStart);
  assert.notEqual(simpleStart, -1);
  assert.notEqual(conversationStart, -1);

  const simpleMode = assistant.slice(simpleStart, conversationStart);
  assert.match(simpleMode, /\{brand\}/);
  assert.match(simpleMode, /<VoiceControl hideIdle \/>/);
  assert.match(
    simpleMode,
    /<Thread simple assistantName=\{assistantName\} \/>/,
  );
  assert.doesNotMatch(
    simpleMode,
    /Explore|Assistant settings|\{accountName\}|<FooterActions|<NewConversationButton/,
  );
  assert.match(
    assistant,
    /aria-label=\{\s*presentation === "simple"\s*\?\s*"Open Conversation Mode controls"\s*:\s*"Return to Simple Mode"/,
  );
});

test("Simple composer does not expose attachment, drop, or suggestion controls", async () => {
  const thread = await readFile(
    new URL(
      "../components/assistant-ui/elements/thread.aui.tsx",
      import.meta.url,
    ),
    "utf8",
  );

  assert.match(thread, /data-simple-mode=\{simple \? "true" : undefined\}/);
  assert.match(thread, /\{!simple && <ComposerAttachments \/>\}/);
  assert.match(
    thread,
    /simple \? <SimpleComposerAction \/> : <ComposerAction \/>/,
  );
  assert.match(
    thread,
    /const SimpleComposerAction[\s\S]*state\.thread\.isRunning && state\.thread\.capabilities\.cancel/,
  );
  assert.match(thread, /\{!simple && \(/);
  assert.match(
    thread,
    /simple \? \(\s*shell\s*\) : \(\s*<ComposerPrimitive\.AttachmentDropzone/,
  );
});
