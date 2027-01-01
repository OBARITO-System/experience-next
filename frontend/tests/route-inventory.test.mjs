import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { test } from "node:test";

const routePath = (relative) =>
  new URL(`../app/${relative}`, import.meta.url);

test("visible account and product links map to implemented local routes", async () => {
  for (const path of [
    "business/page.tsx",
    "government/page.tsx",
    "trust/page.tsx",
    "workspace/page.tsx",
    "search/page.tsx",
    "maps/page.tsx",
    "login/route.ts",
    "c/new/route.ts",
  ]) {
    assert.equal((await stat(routePath(path))).isFile(), true, path);
  }
});

test("Conversation Mode exposes direct product routes outside Simple Mode", async () => {
  const assistant = await readFile(
    new URL("../app/assistant.tsx", import.meta.url),
    "utf8",
  );
  const simpleStart = assistant.indexOf('{presentation === "simple" ? (');
  const conversationStart = assistant.indexOf(") : (", simpleStart);
  const simpleMode = assistant.slice(simpleStart, conversationStart);
  const conversationMode = assistant.slice(conversationStart);

  for (const href of [
    "/search",
    "/maps",
    "/business",
    "/government",
    "/trust",
    "/workspace",
  ]) {
    assert.match(conversationMode, new RegExp(`\\["[^"]+", "${href}"\\]`));
    assert.doesNotMatch(simpleMode, new RegExp(href));
  }
});
