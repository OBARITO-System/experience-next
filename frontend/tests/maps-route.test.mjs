import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("maps route uses the public Search provider without inference", async () => {
  const page = await readFile(
    new URL("../app/maps/maps-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /PublicKnowledgeMapProvider/);
  assert.match(page, /fixtureMapSearchProvider/);
  assert.match(page, /Search visible map area/);
  assert.match(page, /Accessible map results/);
  assert.match(page, /searchBounds/);
  assert.match(page, /cursor: nextCursor/);
  assert.match(page, /canLoadMoreMapSearch/);
  assert.match(page, /editValues/);
  assert.match(page, /Distance ordering needs valid center coordinates/);
  assert.doesNotMatch(page, /\/api\/chat|generative|inference/i);
});

test("map canvas is interactive, keyboard-enabled and has an accessible list fallback", async () => {
  const canvas = await readFile(
    new URL("../components/maps/map-canvas.tsx", import.meta.url),
    "utf8",
  );
  const page = await readFile(
    new URL("../app/maps/maps-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(canvas, /import\("leaflet"\)/);
  assert.match(canvas, /keyboard: true/);
  assert.match(canvas, /Restore center/);
  assert.match(canvas, /clusterMapRecords/);
  assert.match(canvas, /selectedClusterId/);
  assert.match(canvas, /clusterFitCoordinates/);
  assert.match(canvas, /new Set\(markerIndexRef\.current\.values\(\)\)/);
  assert.match(page, /aria-label="Accessible map results"/);
  assert.match(page, /requestAnimationFrame/);
});

test("maps route exposes privacy and distance semantics without remote tile misuse", async () => {
  const page = await readFile(
    new URL("../app/maps/maps-page.tsx", import.meta.url),
    "utf8",
  );
  const canvas = await readFile(
    new URL("../components/maps/map-canvas.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /Private location/);
  assert.match(page, /straight-line geographic calculations/);
  assert.match(page, /OSM road route|OSM road segments/);
  assert.match(page, /RegionalGeocodingProvider|regionalGeocodingProvider/);
  assert.match(page, /routeApiProvider/);
  assert.match(page, /OSM road-network distance/);
  assert.match(page, /routeAbortRef/);
  assert.match(page, /routeApiProvider\.route\([\s\S]*controller\.signal/);
  assert.match(
    page,
    /routeAbortRef\.current === controller[\s\S]*setRoute\(nextRoute\)/,
  );
  assert.doesNotMatch(page, /Open offline fixture/);
  assert.doesNotMatch(canvas, /tileLayer|openstreetmap|tileUrl|fetch\(/i);
});
