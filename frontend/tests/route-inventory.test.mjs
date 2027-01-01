import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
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
    "login/route.ts",
    "c/new/route.ts",
  ]) {
    assert.equal((await stat(routePath(path))).isFile(), true, path);
  }
});

