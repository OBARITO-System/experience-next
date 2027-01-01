import assert from "node:assert/strict";
import test from "node:test";

import {
  boundingBoxForRadius,
  centerOfBoundingBox,
  clusterFitCoordinates,
  clusterMapRecords,
  containsCoordinate,
  distanceKm,
  filterMapRecords,
  radiusForBoundingBox,
  selectedClusterId,
} from "../lib/maps/geometry.ts";
import { GeographicSearchIndex } from "../lib/maps/index.ts";
import {
  FIXTURE_GEO_OUTPUTS,
  FIXTURE_MAP_RECORDS,
  fixtureMapSearchProvider,
} from "../lib/maps/fixtures.ts";
import {
  mapRecordFromPublicKnowledge,
  PublicKnowledgeMapProvider,
} from "../lib/maps/providers.ts";
import {
  parseSearchBounds,
  serializeSearchBounds,
} from "../lib/maps/url-state.ts";
import {
  canLoadMoreMapSearch,
  readMapSearchCenter,
} from "../lib/maps/search-state.ts";

const publicResult = (overrides = {}) => ({
  publicationId: "publication-1",
  title: "Public pump service",
  snippet: "A public business service.",
  score: 0.8,
  entity: { id: "entity-1" },
  claim: { predicate: "pump repair" },
  citation: {
    sourceId: "source-1",
    revisionId: "revision-1",
    publicationId: "publication-1",
    references: [],
  },
  verification: { status: "reviewed" },
  structuredData: {
    "@type": "LocalBusiness",
    serviceType: "pump repair",
    areaServed: ["Cumilla", "Laksam"],
    geo: {
      "@type": "GeoCoordinates",
      latitude: 23.2427,
      longitude: 91.1195,
      publicRadiusMeters: 750,
      publicVisibility: "public",
    },
  },
  selection: {
    entityId: "entity-1",
    publicationId: "publication-1",
    revisionId: "revision-1",
  },
  ...overrides,
});

test("haversine distance is correct across the antimeridian", () => {
  const distance = distanceKm(
    { latitude: 0, longitude: 179.9 },
    { latitude: 0, longitude: -179.9 },
  );
  assert.ok(distance > 22.2);
  assert.ok(distance < 22.3);
});

test("bounding boxes include both sides of the antimeridian", () => {
  const bbox = boundingBoxForRadius(
    { latitude: 0, longitude: 179.99 },
    5,
  );
  assert.ok(bbox.west > bbox.east);
  assert.equal(
    containsCoordinate(bbox, { latitude: 0, longitude: -179.99 }),
    true,
  );
  assert.equal(containsCoordinate(bbox, { latitude: 0, longitude: 0 }), false);
  const center = centerOfBoundingBox(bbox);
  assert.ok(Math.abs(Math.abs(center.longitude) - 180) < 0.01);
  assert.ok(radiusForBoundingBox(bbox) >= 5);
});

test("clustering keeps nearby antimeridian points in one cluster", () => {
  const record = FIXTURE_MAP_RECORDS[0];
  const [left, right] = [-179.99, 179.99].map((longitude, index) => ({
    ...record,
    id: `antimeridian-${index}`,
    location: {
      ...record.location,
      coordinate: { latitude: 0, longitude },
    },
  }));
  const clusters = clusterMapRecords([left, right], 5);
  assert.equal(clusters.length, 1);
  assert.ok(
    Math.abs(Math.abs(clusters[0].coordinate.longitude) - 180) < 0.01,
  );
  const fitCoordinates = clusterFitCoordinates(clusters);
  const longitudes = fitCoordinates.map(
    (coordinate) => coordinate.longitude,
  );
  assert.ok(Math.max(...longitudes) - Math.min(...longitudes) < 0.1);
  assert.equal(selectedClusterId(clusters, left.id), clusters[0].id);

  const multiClusterFit = clusterFitCoordinates([
    {
      id: "west-side",
      coordinate: left.location.coordinate,
      records: [left],
    },
    {
      id: "east-side",
      coordinate: right.location.coordinate,
      records: [right],
    },
  ]);
  const multiClusterLongitudes = multiClusterFit.map(
    (coordinate) => coordinate.longitude,
  );
  assert.ok(
    Math.max(...multiClusterLongitudes) -
      Math.min(...multiClusterLongitudes) <
      0.1,
  );
});

test("map filtering obeys category, administrative area, radius and bbox", () => {
  const matches = filterMapRecords(FIXTURE_MAP_RECORDS, {
    category: "pump",
    administrativeArea: "Laksam",
    center: { latitude: 23.2427, longitude: 91.1195 },
    radiusKm: 2,
    sort: "distance",
  });
  assert.deepEqual(
    matches.map((record) => record.id),
    ["fixture-pump-north"],
  );

  const mapMatches = filterMapRecords(FIXTURE_MAP_RECORDS, {
    bbox: {
      north: 23.47,
      south: 23.2,
      east: 91.2,
      west: 91.1,
    },
  });
  assert.equal(
    mapMatches.some((record) => record.id === "fixture-private-gate"),
    false,
  );
});

test("map clustering groups close records without exposing private locations", () => {
  const clustered = clusterMapRecords(FIXTURE_MAP_RECORDS, 6);
  const publicCoordinateCount = FIXTURE_MAP_RECORDS.filter(
    (record) =>
      record.location.visibility === "public" &&
      record.location.coordinate !== undefined,
  ).length;
  assert.equal(
    clustered.reduce((count, cluster) => count + cluster.records.length, 0),
    publicCoordinateCount,
  );
  assert.ok(clustered.every((cluster) => cluster.records.length >= 1));
  assert.equal(
    clustered.some((cluster) =>
      cluster.records.some((record) => record.location.visibility === "private"),
    ),
    false,
  );
});

test("index applies corrected entities and removes withdrawn records", () => {
  const index = new GeographicSearchIndex();
  const original = FIXTURE_MAP_RECORDS[0];
  const corrected = {
    ...original,
    revisionId: "fixture-pump-north-r3",
    title: "Corrected pump repair cooperative (fictional fixture)",
  };
  index.replace([original, FIXTURE_MAP_RECORDS[1]]);
  index.apply({
    upsert: [corrected],
    withdrawnIds: [FIXTURE_MAP_RECORDS[1].id],
  });

  assert.equal(index.snapshot().length, 1);
  assert.equal(index.snapshot()[0].title, corrected.title);
});

test("public result conversion only promotes explicitly public map coordinates", () => {
  const publicRecord = mapRecordFromPublicKnowledge(publicResult());
  assert.deepEqual(publicRecord.location.coordinate, {
    latitude: 23.2427,
    longitude: 91.1195,
  });
  assert.equal(publicRecord.location.precision, "approximate");

  const privateRecord = mapRecordFromPublicKnowledge(
    publicResult({
      structuredData: {
        "@type": "LocalBusiness",
        serviceType: "pump repair",
        areaServed: [],
        privateLatitude: 23.2427,
        privateLongitude: 91.1195,
      },
    }),
  );
  assert.equal(privateRecord.location.visibility, "private");
  assert.equal(privateRecord.location.coordinate, undefined);

  const preciseRecord = mapRecordFromPublicKnowledge(
    publicResult({
      structuredData: {
        ...publicResult().structuredData,
        geo: FIXTURE_GEO_OUTPUTS.publicPrecise,
      },
    }),
  );
  assert.equal(preciseRecord.location.precision, "precise");

  const explicitApproximate = mapRecordFromPublicKnowledge(
    publicResult({
      structuredData: {
        ...publicResult().structuredData,
        geo: FIXTURE_GEO_OUTPUTS.publicApproximateWithoutPrecision,
      },
    }),
  );
  assert.equal(explicitApproximate.location.precision, "approximate");

  const privateWithoutCoordinates = mapRecordFromPublicKnowledge(
    publicResult({
      structuredData: {
        ...publicResult().structuredData,
        geo: FIXTURE_GEO_OUTPUTS.privateWithoutCoordinates,
      },
    }),
  );
  assert.equal(privateWithoutCoordinates.location.visibility, "private");
  assert.equal(privateWithoutCoordinates.location.coordinate, undefined);

  for (const geo of [
    FIXTURE_GEO_OUTPUTS.malformedPrivateCoordinates,
    FIXTURE_GEO_OUTPUTS.malformedUnknownVisibility,
  ]) {
    assert.equal(
      mapRecordFromPublicKnowledge(
        publicResult({
          structuredData: {
            ...publicResult().structuredData,
            geo,
          },
        }),
      ),
      undefined,
    );
  }

  assert.equal(
    mapRecordFromPublicKnowledge(
      publicResult({
        structuredData: {
          ...publicResult().structuredData,
          geo: {
            ...FIXTURE_GEO_OUTPUTS.malformedMissingVisibility,
            publicPrecision: "precise",
          },
        },
      }),
    ),
    undefined,
  );

  const genericRecord = mapRecordFromPublicKnowledge(
    publicResult({
      structuredData: {
        ...publicResult().structuredData,
        "@type": "Service",
      },
    }),
  );
  assert.equal(genericRecord, undefined);
});

test("public Search provider forwards authorized geographic filters", async () => {
  const requests = [];
  const provider = new PublicKnowledgeMapProvider(async (input) => {
    requests.push(String(input));
    return new Response(
      JSON.stringify({ items: [publicResult()], nextCursor: null }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  await provider.search(
    {
      query: "pump repair",
      language: "en",
      category: "pump",
      administrativeArea: "Laksam",
      center: { latitude: 23.2427, longitude: 91.1195 },
      radiusKm: 25,
      sort: "distance",
      limit: 50,
      cursor: "cursor-2",
    },
    undefined,
  );

  const url = new URL(requests[0], "https://obarito.test");
  assert.equal(
    url.pathname,
    "/api/knowledge/v1/public/knowledge/search",
  );

  assert.equal(
    mapRecordFromPublicKnowledge(
      publicResult({
        structuredData: {
          ...publicResult().structuredData,
          geo: FIXTURE_GEO_OUTPUTS.malformedMissingVisibility,
        },
      }),
    ),
    undefined,
  );
  assert.equal(url.searchParams.get("kind"), "business");
  assert.equal(url.searchParams.get("serviceType"), "pump");
  assert.equal(url.searchParams.get("areaServed"), "Laksam");
  assert.equal(url.searchParams.get("lat"), "23.2427");
  assert.equal(url.searchParams.get("lon"), "91.1195");
  assert.equal(url.searchParams.get("radiusKm"), "25");
  assert.equal(url.searchParams.get("cursor"), "cursor-2");
});

test("distance Search collects all pages before global ordering", async () => {
  const distant = publicResult({
    publicationId: "publication-distant",
    structuredData: {
      ...publicResult().structuredData,
      geo: {
        ...publicResult().structuredData.geo,
        latitude: 23.9,
        longitude: 91.4,
      },
    },
    citation: {
      ...publicResult().citation,
      publicationId: "publication-distant",
    },
    selection: {
      ...publicResult().selection,
      publicationId: "publication-distant",
    },
  });
  const nearby = publicResult({
    publicationId: "publication-nearby",
    structuredData: {
      ...publicResult().structuredData,
      geo: {
        ...publicResult().structuredData.geo,
        latitude: 23.2428,
        longitude: 91.1196,
      },
    },
    citation: {
      ...publicResult().citation,
      publicationId: "publication-nearby",
    },
    selection: {
      ...publicResult().selection,
      publicationId: "publication-nearby",
    },
  });
  const requests = [];
  const provider = new PublicKnowledgeMapProvider(async (input) => {
    const url = new URL(String(input), "https://obarito.test");
    requests.push(url);
    return new Response(
      JSON.stringify(
        url.searchParams.has("cursor")
          ? { items: [nearby], nextCursor: null }
          : { items: [distant], nextCursor: "cursor-2" },
      ),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  const response = await provider.search({
    query: "pump",
    language: "en",
    center: { latitude: 23.2427, longitude: 91.1195 },
    sort: "distance",
    limit: 50,
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].searchParams.get("cursor"), "cursor-2");
  assert.deepEqual(
    response.records.map((record) => record.id),
    ["publication-nearby", "publication-distant"],
  );
  assert.equal(response.nextCursor, null);
});

test("search bounds survive URL restore and pagination requests", async () => {
  const bounds = {
    west: 179.9,
    south: -1,
    east: -179.9,
    north: 1,
  };
  const restored = parseSearchBounds(serializeSearchBounds(bounds));
  assert.deepEqual(restored, bounds);
  const requests = [];
  const provider = new PublicKnowledgeMapProvider(async (input) => {
    requests.push(new URL(String(input), "https://obarito.test"));
    return new Response(
      JSON.stringify({ items: [], nextCursor: null }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  await provider.search({
    query: "pump",
    language: "en",
    bbox: restored,
    cursor: "cursor-2",
    sort: "relevance",
    limit: 50,
  });
  assert.equal(requests[0].searchParams.get("cursor"), "cursor-2");
});

test("editing submitted filters invalidates the load-more cursor", () => {
  const submitted = {
    query: "pump",
    language: "en",
    category: "",
    administrativeArea: "Cumilla",
    latitude: "",
    longitude: "",
    radiusKm: "25",
    sort: "relevance",
  };
  assert.equal(
    canLoadMoreMapSearch("cursor-2", { ...submitted }, submitted),
    true,
  );
  assert.equal(
    canLoadMoreMapSearch(
      "cursor-2",
      { ...submitted, administrativeArea: "Laksam" },
      submitted,
    ),
    false,
  );
});

test("distance sorting requires an explicitly valid center", async () => {
  const values = {
    query: "pump",
    language: "en",
    category: "",
    administrativeArea: "",
    latitude: "23.2427",
    longitude: "",
    radiusKm: "25",
    sort: "distance",
  };
  assert.equal(readMapSearchCenter(values), undefined);
  assert.deepEqual(
    readMapSearchCenter({ ...values, longitude: "91.1195" }),
    { latitude: 23.2427, longitude: 91.1195 },
  );
  assert.equal(readMapSearchCenter({ ...values, latitude: "91" }), undefined);
  const request = {
    query: "pump",
    language: "en",
    sort: "distance",
    limit: 50,
  };
  await assert.rejects(
    fixtureMapSearchProvider.search(request),
    /valid search center/,
  );
  await assert.rejects(
    new PublicKnowledgeMapProvider().search(request),
    /valid search center/,
  );
});

test("non-LocalBusiness Search results are rejected from the map", async () => {
  const provider = new PublicKnowledgeMapProvider(async () =>
    new Response(
      JSON.stringify({
        items: [
          publicResult({
            structuredData: {
              ...publicResult().structuredData,
              "@type": "Service",
            },
          }),
        ],
        nextCursor: null,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  );
  const response = await provider.search({
    query: "service",
    language: "en",
    sort: "relevance",
    limit: 50,
  });
  assert.equal(response.records.length, 0);
});

test("business verification remains independent from location precision", () => {
  const regionRecord = FIXTURE_MAP_RECORDS.find(
    (record) => record.id === "fixture-river-electric",
  );
  assert.equal(regionRecord.location.precision, "region");
  assert.equal(regionRecord.location.coordinate, undefined);
  assert.equal(regionRecord.verificationStatus, "verified-business");
  const publicPreciseRecord = FIXTURE_MAP_RECORDS.find(
    (record) => record.id === "fixture-public-help-desk",
  );
  assert.equal(publicPreciseRecord.location.precision, "precise");
  assert.equal(publicPreciseRecord.location.visibility, "public");
});
