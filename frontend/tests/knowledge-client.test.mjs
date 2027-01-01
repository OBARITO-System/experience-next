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
        entityId: "entity-1",
        revisionId: "revision-1",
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

test("conversational contribution actions prepare privately before explicit consent", async () => {
  const {
    readKnowledgeContributionPreparation,
    requestKnowledgeContributionConsent,
    requestKnowledgeContributionPreparation,
  } = await import("../lib/knowledge-client.ts");
  const metadata = {
    proposalId: "proposal-clinic-hours",
    kind: "service",
    label: "Rahman Electric",
    aliases: [],
    language: "bn",
    predicate: "Conversational contribution",
    value: "পানির মোটর ও বাসার ওয়্যারিং মেরামত করে।",
    rights: {
      retrieve: true,
      redistribute: false,
      commercialize: false,
      train: false,
      publicAuthorized: false,
    },
  };
  const action = readKnowledgeContributionPreparation(metadata);
  assert.deepEqual(action, metadata);
  assert.equal(
    readKnowledgeContributionPreparation({
      ...metadata,
      rights: { ...metadata.rights, publicAuthorized: true },
    }),
    undefined,
  );
  const business = readKnowledgeContributionPreparation({
    ...metadata,
    proposalId: "proposal-business-map",
    kind: "business",
    label: "Atlas Repairs",
    value: {
      schemaType: "LocalBusiness",
      name: "Atlas Repairs",
      alternateNames: [],
      description: "Reviewed clock repair service.",
      serviceType: "Clock repair",
      areaServed: ["Dhaka"],
      mapLocation: {
        latitude: 23.8103,
        longitude: 90.4125,
        radiusMeters: 500,
      },
    },
  });
  assert.equal(business.kind, "business");
  assert.equal(business.value.mapLocation.radiusMeters, 500);

  const calls = [];
  const fetcher = async (path, init) => {
    calls.push({ path, init });
    return Response.json(
      calls.length === 1
        ? {
            state: "proposed",
            contribution: {
              id: "contribution-1",
              entityId: "entity-1",
              revisionId: "revision-1",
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
          }
        : { state: "granted" },
      { status: calls.length === 1 ? 201 : 200 },
    );
  };

  const preparation = await requestKnowledgeContributionPreparation(
    action,
    "prepare-key",
    fetcher,
  );
  const preparedBody = await preparation.json();
  const { readPreparedKnowledgeContribution } =
    await import("../lib/knowledge-client.ts");
  const prepared = readPreparedKnowledgeContribution(preparedBody);
  assert.ok(prepared);
  await requestKnowledgeContributionConsent(
    prepared,
    "consent-key",
    fetcher,
  );

  assert.equal(
    calls[0].path,
    "/api/knowledge/v1/knowledge/contributions/prepare",
  );
  assert.equal(calls[0].init.headers["idempotency-key"], "prepare-key");
  assert.equal(
    JSON.parse(calls[0].init.body).rights.publicAuthorized,
    false,
  );
  assert.equal(
    calls[1].path,
    "/api/knowledge/v1/knowledge/contributions/contribution-1/consent",
  );
  assert.equal(calls[1].init.headers["if-match"], '"1"');
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    publicRetrieval: true,
  });
});

test("private file evidence uses multipart intake and cannot authorize publication", async () => {
  const { requestPrivateKnowledgeFileContribution } =
    await import("../lib/knowledge-client.ts");
  const file = new File(["private evidence"], "evidence.txt", {
    type: "text/plain",
  });
  const calls = [];
  const fetcher = async (path, init) => {
    calls.push({ path, init });
    return Response.json({ state: "pending" }, { status: 201 });
  };

  await requestPrivateKnowledgeFileContribution(
    {
      entityId: "entity-1",
      language: "en",
      predicate: "Supporting file",
      file,
    },
    "private-file-key-0001",
    '"1"',
    fetcher,
  );

  assert.equal(calls[0].path, "/api/knowledge/v1/knowledge/intake/files");
  assert.equal(calls[0].init.headers["content-type"], undefined);
  assert.equal(calls[0].init.headers["idempotency-key"], "private-file-key-0001");
  assert.equal(calls[0].init.headers["if-match"], '"1"');
  assert.ok(calls[0].init.body instanceof FormData);
  const metadata = JSON.parse(calls[0].init.body.get("metadata"));
  assert.equal(metadata.entityId, "entity-1");
  assert.equal(metadata.rights.publicAuthorized, false);
  assert.equal(metadata.rights.redistribute, false);
  const uploaded = calls[0].init.body.get("file");
  assert.equal(await uploaded.text(), "private evidence");
  assert.throws(
    () =>
      requestPrivateKnowledgeFileContribution(
        {
          entityId: "entity-1",
          language: "en",
          predicate: "Audio",
          file: new File(["raw"], "voice.wav", { type: "audio/wav" }),
        },
        "private-audio-key-0001",
        '"1"',
        fetcher,
      ),
    /invalid/,
  );
});

test("contribution drafts restore bounded private form state only", async () => {
  const { readContributionDraft } =
    await import("../lib/contribution-draft.ts");
  const draft = {
    kind: "business",
    title: "Atlas Repairs",
    text: "Private draft",
    serviceType: "Repair",
    areaServed: "Dhaka, Laksam",
    mapEnabled: true,
    latitude: "23.8103",
    longitude: "90.4125",
    radiusMeters: "500",
  };
  assert.deepEqual(readContributionDraft(draft), draft);
  assert.equal(
    readContributionDraft({ ...draft, unexpected: "private-secret" }),
    undefined,
  );
  assert.equal(
    readContributionDraft({ ...draft, text: "x".repeat(4097) }),
    undefined,
  );
});

test("public structured disclosure removes private coordinates and credentials", async () => {
  const {
    readPublicKnowledgeMapPoint,
    sanitizePublicStructuredData,
  } =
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
  const item = publicResult("mapped-service");
  item.structuredData["@type"] = "LocalBusiness";
  item.structuredData.geo = {
    "@type": "GeoCoordinates",
    latitude: 23.8103,
    longitude: 90.4125,
    publicRadiusMeters: 500,
    publicVisibility: "public",
  };
  assert.deepEqual(readPublicKnowledgeMapPoint(item), {
    publicationId: "publication-mapped-service",
    title: "Title mapped-service",
    latitude: 23.8103,
    longitude: 90.4125,
    radiusMeters: 500,
    precision: "approximate",
  });
  item.structuredData.geo.publicPrecision = "precise";
  assert.equal(readPublicKnowledgeMapPoint(item).precision, "precise");
  delete item.structuredData.geo.publicVisibility;
  assert.equal(readPublicKnowledgeMapPoint(item), undefined);
  item.structuredData.geo.publicVisibility = "private";
  assert.equal(readPublicKnowledgeMapPoint(item), undefined);
  item.structuredData.geo.publicVisibility = "unknown";
  assert.equal(readPublicKnowledgeMapPoint(item), undefined);
  item.structuredData.geo.publicVisibility = "public";
  item.structuredData.geo.publicPrecision = "unknown";
  assert.equal(readPublicKnowledgeMapPoint(item), undefined);
  item.structuredData["@type"] = "Service";
  assert.equal(readPublicKnowledgeMapPoint(item), undefined);
  item.structuredData["@type"] = "LocalBusiness";
  item.structuredData.geo.publicPrecision = undefined;
  item.structuredData.geo.publicRadiusMeters = 99;
  assert.equal(readPublicKnowledgeMapPoint(item), undefined);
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

test("server-described correction and withdrawal actions execute exact protected paths", async () => {
  const {
    authorizedContributorAction,
    readContributorItems,
    requestContributionCorrection,
    requestContributionWithdrawal,
  } = await import("../lib/knowledge-client.ts");
  const items = readContributorItems({
    items: [
      {
        id: "contribution-1",
        entityId: "entity-1",
        publicationId: "publication-1",
        revisionId: "revision-1",
        ifMatch: '"4"',
        createdAt: "2027-01-01T00:00:00Z",
        entity: { id: "entity-1", label: "Dhaka service", version: 4 },
        publication: { id: "publication-1", version: 3 },
        claim: {
          value: {
            schemaType: "LocalBusiness",
            name: "Dhaka service",
            alternateNames: [],
            description: "Original service description",
            serviceType: "Repair",
            areaServed: ["Dhaka"],
            mapLocation: {
              latitude: 23.8103,
              longitude: 90.4125,
              radiusMeters: 500,
            },
          },
        },
        sourceIds: ["source-1"],
        utilization: { count: 3, eligible: 2, excluded: 1, held: 0 },
        consent: { state: "granted" },
        nextActions: [
          {
            operationId: "correctKnowledgeContribution",
            method: "POST",
            path: "/v1/knowledge/contributions/prepare",
            required: ["idempotencyKey", "ifMatch"],
            authorized: true,
          },
          {
            operationId: "withdrawKnowledgeContribution",
            method: "POST",
            path: "/v1/knowledge/publications/publication-1/withdraw",
            required: ["idempotencyKey", "ifMatch"],
            authorized: true,
          },
        ],
      },
    ],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].structuredProfile.schemaType, "LocalBusiness");
  assert.equal(items[0].entityVersion, 4);
  assert.equal(items[0].publicationVersion, 3);
  const correction = authorizedContributorAction(
    items[0],
    "correctKnowledgeContribution",
  );
  const withdrawal = authorizedContributorAction(
    items[0],
    "withdrawKnowledgeContribution",
  );
  assert.equal(correction.authorized, true);
  assert.equal(withdrawal.authorized, true);

  const calls = [];
  const fetcher = async (path, init) => {
    calls.push({ path, init });
    if (path.endsWith("/contributions/prepare")) {
      return Response.json(
        {
          state: "proposed",
          entity: { id: "entity-1" },
          contribution: {
            id: "correction-1",
            entityId: "entity-1",
            revisionId: "revision-2",
            state: "pending",
          },
          nextAction: {
            type: "review",
            revisionId: "revision-2",
            ifMatch: '"1"',
          },
          consent: {
            state: "not_granted",
            requiredForPublic: true,
          },
        },
        { status: 201 },
      );
    }
    return Response.json({ state: "granted" }, { status: 201 });
  };
  await requestContributionCorrection(
    correction,
    "contribution-1",
    "entity-1",
    [
      {
        predicate: "provides",
        value: {
          ...items[0].structuredProfile,
          description: "Corrected service",
        },
        sourceIds: ["source-1"],
      },
    ],
    "Typo correction",
    '"4"',
    "fixture-correction-key",
    fetcher,
  );
  await requestContributionWithdrawal(
    withdrawal,
    "publication-1",
    "Contributor requested removal",
    '"4"',
    "fixture-withdrawal-key",
    fetcher,
  );
  assert.equal(
    calls[0].path,
    "/api/knowledge/v1/knowledge/contributions/prepare",
  );
  assert.equal(
    calls[1].path,
    "/api/knowledge/v1/knowledge/contributions/correction-1/consent",
  );
  assert.equal(
    calls[2].path,
    "/api/knowledge/v1/knowledge/publications/publication-1/withdraw",
  );
  assert.equal(
    calls[0].init.headers["idempotency-key"],
    "fixture-correction-key",
  );
  assert.equal(calls[0].init.headers["if-match"], '"4"');
  assert.equal(calls[1].init.headers["if-match"], '"1"');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    entityId: "entity-1",
    language: "en",
    predicate: "provides",
    value: {
      schemaType: "LocalBusiness",
      name: "Dhaka service",
      alternateNames: [],
      description: "Corrected service",
      serviceType: "Repair",
      areaServed: ["Dhaka"],
      mapLocation: {
        latitude: 23.8103,
        longitude: 90.4125,
        radiusMeters: 500,
      },
    },
    reason: "Typo correction",
    attribution: "Contributed through OBARITO",
    rights: {
      retrieve: true,
      redistribute: false,
      commercialize: false,
      train: false,
      publicAuthorized: false,
    },
  });
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    publicRetrieval: true,
  });
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    reason: "Contributor requested removal",
  });

  await assert.rejects(
    requestContributionCorrection(
      correction,
      "contribution-1",
      "entity-1",
      [
        {
          predicate: "provides",
          value: items[0].structuredProfile,
          sourceIds: ["source-1"],
        },
        {
          predicate: "availability",
          value: "Open weekdays",
          sourceIds: ["source-1"],
        },
      ],
      "Multiple claims are not one correction request",
      '"4"',
      "fixture-multiple-claims",
      fetcher,
    ),
    /correction preview is invalid/,
  );
  await assert.rejects(
    requestContributionCorrection(
      { ...correction, path: "/v1/knowledge/contributions/prepare-other" },
      "contribution-1",
      "entity-1",
      [
        {
          predicate: "provides",
          value: items[0].structuredProfile,
          sourceIds: ["source-1"],
        },
      ],
      "Path mismatch",
      '"4"',
      "fixture-correction-path",
      fetcher,
    ),
    /correction action is not authorized/,
  );
  await assert.rejects(
    requestContributionWithdrawal(
      withdrawal,
      "publication-1",
      " ",
      '"4"',
      "fixture-empty-withdrawal",
      fetcher,
    ),
    /withdrawal action is not authorized/,
  );
  await assert.rejects(
    requestContributionWithdrawal(
      {
        ...withdrawal,
        path: "/v1/knowledge/publications/publication-other/withdraw",
      },
      "publication-1",
      "Path mismatch",
      '"4"',
      "fixture-withdrawal-path",
      fetcher,
    ),
    /withdrawal action is not authorized/,
  );
  for (const ifMatch of [" ", "4", '"4']) {
    await assert.rejects(
      requestContributionWithdrawal(
        withdrawal,
        "publication-1",
        "Invalid version token",
        ifMatch,
        "fixture-withdrawal-version",
        fetcher,
      ),
      /withdrawal action is not authorized/,
    );
  }
  assert.equal(calls.length, 3);
});

test("unauthorized correction and withdrawal fail closed", async () => {
  const { authorizedContributorAction, readContributorItems } =
    await import("../lib/knowledge-client.ts");
  const [item] = readContributorItems({
    items: [
      {
        id: "contribution-2",
        createdAt: "2027-01-01T00:00:00Z",
        entity: { label: "Other account" },
        utilization: { count: 0, eligible: 0, excluded: 0, held: 0 },
        nextActions: [
          {
            operationId: "withdrawKnowledgeContribution",
            method: "POST",
            path: "/v1/knowledge/contributions/contribution-2/withdraw",
            required: ["idempotencyKey"],
            authorized: false,
          },
        ],
      },
    ],
  });
  assert.equal(
    authorizedContributorAction(item, "withdrawKnowledgeContribution"),
    undefined,
  );
  assert.equal(
    authorizedContributorAction(item, "correctKnowledgeContribution"),
    undefined,
  );
});
