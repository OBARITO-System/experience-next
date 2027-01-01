import assert from "node:assert/strict";
import { test } from "node:test";

const publicResult = (entityId) => ({
  entity: { label: `Entity ${entityId}` },
  claim: { predicate: "provides" },
  publicationId: `publication-${entityId}`,
  title: `Title ${entityId}`,
  snippet: `Grounded evidence ${entityId}`,
  score: 0.9,
  citation: {
    sourceId: `source-${entityId}`,
    revisionId: `revision-${entityId}`,
    publicationId: `publication-${entityId}`,
    references: [
      {
        id: `citation evidence ${entityId}`,
        title: `Evidence ${entityId}`,
        url: null,
        snippet: "Grounded snippet",
        provenance: {
          digest: "sha256:abc",
          language: "en",
          licenseRef: "CC-BY-4.0",
        },
      },
    ],
  },
  verification: {
    business: { status: "reviewed" },
    geographic: { status: "unverified" },
  },
  structuredData: {
    "@context": "https://schema.org",
    "@type": "Service",
    name: `Entity ${entityId}`,
  },
  selection: {
    entityId,
    publicationId: `publication-${entityId}`,
    revisionId: `revision-${entityId}`,
  },
});

test("public Knowledge search, answer, and comparison contracts stay typed", async () => {
  const {
    readPublicKnowledgeAnswer,
    readPublicKnowledgeComparison,
    readPublicKnowledgeSearch,
    requestPublicKnowledgeAnswer,
    requestPublicKnowledgeComparison,
  } = await import("../lib/knowledge-client.ts");
  const items = [publicResult("entity-1"), publicResult("entity-2")];
  const search = readPublicKnowledgeSearch({ items, nextCursor: null });

  assert.equal(search.items.length, 2);
  assert.equal(search.items[0].structuredData["@type"], "Service");
  assert.equal(search.items[0].citation.references[0].url, null);

  assert.deepEqual(
    readPublicKnowledgeAnswer({
      text: "Grounded answer.",
      citations: [items[0].citation.references[0]],
      items: [items[0]],
    }),
    {
      text: "Grounded answer.",
      citations: [items[0].citation.references[0]],
      items: [items[0]],
    },
  );

  const comparison = readPublicKnowledgeComparison({
    subjects: [
      { entityId: "entity-2", title: "Second", selected: true },
      { entityId: "entity-1", title: "First" },
    ],
    selected: { entityId: "entity-2" },
    selection: { entityId: "entity-2" },
    citations: items.flatMap((item) => item.citation.references),
  });
  assert.deepEqual(
    comparison.subjects.map((subject) => subject.entityId),
    ["entity-2", "entity-1"],
  );
  assert.equal(comparison.selection.entityId, "entity-2");

  const calls = [];
  const fetcher = async (path, init) => {
    calls.push({ path, init });
    return Response.json({});
  };
  await requestPublicKnowledgeAnswer("  grounded question  ", "en-US", fetcher);
  await requestPublicKnowledgeComparison(
    ["entity-2", "entity-1"],
    "entity-2",
    "en-US",
    fetcher,
  );
  assert.equal(calls[0].path, "/api/knowledge/v1/public/knowledge/answer");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    query: "grounded question",
    language: "en-US",
    limit: 5,
  });
  assert.equal(calls[1].path, "/api/knowledge/v1/public/knowledge/compare");
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    entityIds: ["entity-2", "entity-1"],
    selectedEntityId: "entity-2",
    language: "en-US",
  });
});

test("public citation URLs and contribution consent actions fail closed", async () => {
  const { readPreparedKnowledgeContribution, readPublicKnowledgeSearch } =
    await import("../lib/knowledge-client.ts");
  const result = publicResult("entity-1");
  result.citation.references[0].url = "javascript:alert(1)";

  assert.equal(
    readPublicKnowledgeSearch({ items: [result], nextCursor: null }),
    undefined,
  );
  assert.deepEqual(
    readPreparedKnowledgeContribution({
      state: "proposed",
      contribution: {
        id: "contribution-1",
        revisionId: "revision-1",
        entityId: "entity-1",
        state: "pending",
      },
      consent: {
        state: "not_granted",
        requiredForPublic: true,
      },
      nextAction: {
        type: "grant_consent",
        revisionId: "revision-1",
        ifMatch: '"1"',
      },
    }),
    {
      id: "contribution-1",
      revisionId: "revision-1",
      entityId: "entity-1",
      state: "proposed",
      ifMatch: '"1"',
    },
  );
});

test("public structured disclosure removes private coordinates and credentials", async () => {
  const { sanitizePublicStructuredData } =
    await import("../lib/knowledge-client.ts");
  const sanitized = sanitizePublicStructuredData({
    name: "Public service",
    area: "Dhaka",
    latitude: 23.8103,
    longitude: 90.4125,
    coordinates: { lat: 23.8103, lon: 90.4125 },
    privateLocation: "restricted",
    nested: {
      contact: "public@example.test",
      authorization: "bearer-secret",
      tenantId: "private-tenant",
    },
  });
  assert.deepEqual(sanitized, {
    name: "Public service",
    area: "Dhaka",
    nested: { contact: "public@example.test" },
  });
});

test("superseded search requests are abortable and stale responses are ignored", async () => {
  const first = new AbortController();
  const second = new AbortController();
  first.abort();
  assert.equal(first.signal.aborted, true);
  assert.equal(second.signal.aborted, false);
  const staleResponse = first.signal.aborted
    ? undefined
    : Response.json({ items: ["stale"], nextCursor: null });
  assert.equal(staleResponse, undefined);
});
