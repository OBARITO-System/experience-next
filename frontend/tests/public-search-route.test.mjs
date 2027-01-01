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
    "PublicKnowledgeMap",
  ]) {
    assert.match(page, new RegExp(text));
  }
});

test("business contribution UI requires explicit public map opt-in", async () => {
  const assistant = await readFile(
    new URL("../app/assistant.tsx", import.meta.url),
    "utf8",
  );
  const map = await readFile(
    new URL("../components/public-knowledge-map.tsx", import.meta.url),
    "utf8",
  );
  for (const text of [
    'schemaType: "LocalBusiness"',
    "contributionMapEnabled",
    "PublicKnowledgeMap",
  ]) {
    assert.match(assistant, new RegExp(text));
  }
  assert.match(map, /readPublicKnowledgeMapPoint/);
  assert.match(map, /opted-in location/);
  assert.doesNotMatch(map, /openstreetmap|google\.com|fetch\(/i);
});
