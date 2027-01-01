import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("direct Search route is independent from generative chat", async () => {
  const page = await readFile(
    new URL("../app/search/search-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /publicKnowledgeSearchUrl/);
  assert.match(page, /readPublicKnowledgeSearch/);
  assert.match(page, /requestPublicKnowledgeComparison/);
  assert.doesNotMatch(page, /\/api\/chat|\/agents\/chat|generative|inference/i);
});

test("direct Search exposes filters, stable URLs, pagination and source inspection", async () => {
  const page = await readFile(
    new URL("../app/search/search-page.tsx", import.meta.url),
    "utf8",
  );
  for (const text of [
    "serviceType",
    "areaServed",
    "lat",
    "lon",
    "radiusKm",
    "nextCursor",
    "resultHref",
    "Verification:",
    "Inspect source and public structured data",
    "Compare selected",
  ]) {
    assert.match(page, new RegExp(text));
  }
});
