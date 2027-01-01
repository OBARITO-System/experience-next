export type KnowledgeCitation = {
  id: string;
  title: string;
  url: string | null;
  snippet: string;
  provenance: {
    digest: string;
    language: string;
    licenseRef: string;
  };
};

export type PublicKnowledgeResult = {
  publicationId: string;
  title: string;
  snippet: string;
  score: number;
  entity: Record<string, unknown>;
  claim: Record<string, unknown>;
  citation: {
    sourceId: string;
    revisionId: string;
    publicationId: string;
    references: KnowledgeCitation[];
  };
  verification: Record<string, unknown>;
  structuredData: Record<string, unknown>;
  selection: {
    entityId: string;
    publicationId: string;
    revisionId: string;
  };
};

export type PublicKnowledgeSearch = {
  items: PublicKnowledgeResult[];
  nextCursor: string | null;
};

export type PublicKnowledgeAnswer = {
  text: string;
  citations: KnowledgeCitation[];
  items: PublicKnowledgeResult[];
};

export type PublicKnowledgeComparison = {
  subjects: Record<string, unknown>[];
  selected?: unknown;
  selection?: { entityId: string };
  citations: KnowledgeCitation[];
  facets?: Record<string, unknown>;
};

export type PreparedKnowledgeContribution = {
  id: string;
  revisionId: string;
  entityId: string;
  state: "proposed";
  ifMatch: string;
};

export type KnowledgeContributionPreparation = {
  proposalId: string;
  kind: "service" | "business";
  label: string;
  aliases: string[];
  language: string;
  predicate: string;
  value: string | KnowledgeStructuredBusinessProfile;
  rights: {
    retrieve: boolean;
    redistribute: boolean;
    commercialize: boolean;
    train: boolean;
    publicAuthorized: boolean;
  };
};

export type KnowledgeStructuredBusinessProfile = {
  schemaType: "LocalBusiness";
  name: string;
  alternateNames: string[];
  description: string;
  serviceType: string;
  areaServed: string[];
  mapLocation?: {
    latitude: number;
    longitude: number;
    radiusMeters: number;
  };
};

export type PublicKnowledgeMapPoint = {
  publicationId: string;
  title: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  precision: "precise" | "approximate";
};

export type ContributorItem = {
  id: string;
  entityId?: string;
  entityVersion?: number;
  publicationId?: string;
  publicationVersion?: number;
  revisionId?: string;
  ifMatch?: string;
  state: string;
  title: string;
  createdAt: string;
  sourceIds: string[];
  nextActions: ContributorNextAction[];
  structuredProfile?: KnowledgeStructuredBusinessProfile;
  utilization: {
    count: number;
    eligible: number;
    excluded: number;
    held: number;
  };
};

export type ContributorNextAction = {
  operationId: string;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  required: ("idempotencyKey" | "ifMatch")[];
  authorized: boolean;
};

const actionMethod = (
  value: unknown,
): ContributorNextAction["method"] | undefined =>
  value === "GET" ||
  value === "POST" ||
  value === "PATCH" ||
  value === "PUT" ||
  value === "DELETE"
    ? value
    : undefined;

export const readContributorNextActions = (
  value: unknown,
): ContributorNextAction[] => {
  if (!Array.isArray(value) || value.length > 20) return [];
  const actions: ContributorNextAction[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate)) continue;
    const operationId = text(candidate.operationId);
    const method = actionMethod(candidate.method);
    const path =
      typeof candidate.path === "string" &&
      /^\/v1\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(candidate.path)
        ? candidate.path
        : undefined;
    if (
      !operationId ||
      !method ||
      !path ||
      typeof candidate.authorized !== "boolean" ||
      !Array.isArray(candidate.required)
    ) {
      continue;
    }
    const required = candidate.required.filter(
      (item): item is "idempotencyKey" | "ifMatch" =>
        item === "idempotencyKey" || item === "ifMatch",
    );
    if (required.length !== candidate.required.length || required.length > 2) {
      continue;
    }
    actions.push({
      operationId,
      method,
      path,
      required,
      authorized: candidate.authorized,
    });
  }
  return actions;
};

export const authorizedContributorAction = (
  item: ContributorItem,
  operationId: "correctKnowledgeContribution" | "withdrawKnowledgeContribution",
) =>
  item.nextActions.find(
    (action) =>
      action.authorized &&
      action.operationId === operationId &&
      action.method === "POST",
  );

type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const text = (value: unknown) =>
  typeof value === "string" && value.length <= 4096 ? value : undefined;

const identity = (value: unknown) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 128 &&
  /^[A-Za-z0-9._:-]+$/.test(value)
    ? value
    : undefined;

const validIdempotencyKey = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 16 &&
  value.length <= 128 &&
  /^[A-Za-z0-9._:-]+$/.test(value);

const validIfMatch = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 500 &&
  /^"[1-9][0-9]*"$/.test(value);

const safeUrl = (value: unknown) => {
  if (value === null) return null;
  if (typeof value !== "string" || value.length > 4096) return;
  try {
    const url = new URL(value);
    return !url.username &&
      !url.password &&
      (url.protocol === "https:" || url.protocol === "http:")
      ? url.href
      : undefined;
  } catch {
    return;
  }
};

const PRIVATE_DISCLOSURE_KEYS =
  /(?:^|[_-])(coordinate|coordinates|latitude|longitude|lat|lon|precise[_-]?location|private[_-]?location)(?:$|[_-])/i;

const isPrivateDisclosureKey = (key: string) =>
  /(?:private|internal|tenant|actor|authorization|credential|cookie|token)/i.test(
    key,
  ) || PRIVATE_DISCLOSURE_KEYS.test(key);

export const sanitizePublicStructuredData = (
  value: unknown,
  depth = 0,
): unknown => {
  if (depth > 8) return undefined;
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => sanitizePublicStructuredData(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (!isRecord(value)) {
    return typeof value === "string" && value.length <= 4096
      ? value
      : typeof value === "number" && Number.isFinite(value)
        ? value
        : typeof value === "boolean"
          ? value
          : undefined;
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value).slice(0, 100)) {
    if (isPrivateDisclosureKey(key)) continue;
    const safe = sanitizePublicStructuredData(nested, depth + 1);
    if (safe !== undefined) sanitized[key] = safe;
  }
  return sanitized;
};

export const readPublicKnowledgeMapPoint = (
  item: PublicKnowledgeResult,
): PublicKnowledgeMapPoint | undefined => {
  if (item.structuredData["@type"] !== "LocalBusiness") return;
  const geo = item.structuredData.geo;
  if (
    !isRecord(geo) ||
    geo["@type"] !== "GeoCoordinates" ||
    geo.publicVisibility !== "public"
  ) {
    return;
  }
  const latitude = geo.latitude;
  const longitude = geo.longitude;
  const radiusMeters = geo.publicRadiusMeters;
  const precision =
    geo.publicPrecision === undefined ? "approximate" : geo.publicPrecision;
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    typeof radiusMeters !== "number" ||
    !Number.isInteger(radiusMeters) ||
    radiusMeters < 100 ||
    radiusMeters > 10_000 ||
    (precision !== "precise" && precision !== "approximate")
  ) {
    return;
  }
  return {
    publicationId: item.publicationId,
    title: item.title,
    latitude,
    longitude,
    radiusMeters,
    precision,
  };
};

const readCitation = (value: unknown): KnowledgeCitation | undefined => {
  if (!isRecord(value) || !isRecord(value.provenance)) return;
  const id = text(value.id);
  const title = text(value.title);
  const url = safeUrl(value.url);
  const snippet = text(value.snippet);
  const digest = text(value.provenance.digest);
  const language = text(value.provenance.language);
  const licenseRef = text(value.provenance.licenseRef);
  if (
    !id ||
    title === undefined ||
    url === undefined ||
    snippet === undefined ||
    !digest ||
    language === undefined ||
    licenseRef === undefined
  ) {
    return;
  }
  return {
    id,
    title,
    url,
    snippet,
    provenance: { digest, language, licenseRef },
  };
};

const readCitations = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 100) return;
  const citations = value.map(readCitation);
  return citations.every(
    (citation): citation is KnowledgeCitation => citation !== undefined,
  )
    ? citations
    : undefined;
};

const readKnowledgeStructuredBusinessProfile = (
  value: unknown,
): KnowledgeStructuredBusinessProfile | undefined => {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "schemaType",
          "name",
          "alternateNames",
          "description",
          "serviceType",
          "areaServed",
          "mapLocation",
        ].includes(key),
    ) ||
    value.schemaType !== "LocalBusiness"
  ) {
    return;
  }
  const name = text(value.name)?.trim();
  const description = text(value.description);
  const serviceType = text(value.serviceType)?.trim();
  if (
    !name ||
    name.length > 500 ||
    description === undefined ||
    description.length > 5_000 ||
    !serviceType ||
    serviceType.length > 300 ||
    !Array.isArray(value.alternateNames) ||
    value.alternateNames.length > 20 ||
    !value.alternateNames.every(
      (item) => typeof item === "string" && item.length <= 500,
    ) ||
    !Array.isArray(value.areaServed) ||
    value.areaServed.length > 20 ||
    !value.areaServed.every(
      (item) => typeof item === "string" && item.length <= 500,
    )
  ) {
    return;
  }
  let mapLocation: KnowledgeStructuredBusinessProfile["mapLocation"];
  if (value.mapLocation !== undefined) {
    if (!isRecord(value.mapLocation)) return;
    const latitude = value.mapLocation.latitude;
    const longitude = value.mapLocation.longitude;
    const radiusMeters = value.mapLocation.radiusMeters;
    if (
      Object.keys(value.mapLocation).some(
        (key) =>
          !["latitude", "longitude", "radiusMeters"].includes(key),
      ) ||
      typeof latitude !== "number" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      typeof longitude !== "number" ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      typeof radiusMeters !== "number" ||
      !Number.isInteger(radiusMeters) ||
      radiusMeters < 100 ||
      radiusMeters > 10_000
    ) {
      return;
    }
    mapLocation = { latitude, longitude, radiusMeters };
  }
  return {
    schemaType: "LocalBusiness",
    name,
    alternateNames: value.alternateNames.map((item) => item.trim()),
    description,
    serviceType,
    areaServed: value.areaServed.map((item) => item.trim()),
    ...(mapLocation ? { mapLocation } : {}),
  };
};

const readPublicResult = (
  value: unknown,
): PublicKnowledgeResult | undefined => {
  if (
    !isRecord(value) ||
    !isRecord(value.entity) ||
    !isRecord(value.claim) ||
    !isRecord(value.citation) ||
    !isRecord(value.verification) ||
    !isRecord(value.structuredData) ||
    !isRecord(value.selection)
  ) {
    return;
  }
  const publicationId = identity(value.publicationId);
  const title = text(value.title);
  const snippet = text(value.snippet);
  const sourceId = identity(value.citation.sourceId);
  const revisionId = identity(value.citation.revisionId);
  const citationPublicationId = identity(value.citation.publicationId);
  const references = readCitations(value.citation.references);
  const entityId = identity(value.selection.entityId);
  const selectionPublicationId = identity(value.selection.publicationId);
  const selectionRevisionId = identity(value.selection.revisionId);
  if (
    !publicationId ||
    title === undefined ||
    snippet === undefined ||
    typeof value.score !== "number" ||
    !Number.isFinite(value.score) ||
    !sourceId ||
    !revisionId ||
    !citationPublicationId ||
    !references ||
    !entityId ||
    !selectionPublicationId ||
    !selectionRevisionId
  ) {
    return;
  }
  return {
    publicationId,
    title,
    snippet,
    score: value.score,
    entity: value.entity,
    claim: value.claim,
    citation: {
      sourceId,
      revisionId,
      publicationId: citationPublicationId,
      references,
    },
    verification: value.verification,
    structuredData: value.structuredData,
    selection: {
      entityId,
      publicationId: selectionPublicationId,
      revisionId: selectionRevisionId,
    },
  };
};

const readResults = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 100) return;
  const items = value.map(readPublicResult);
  return items.every(
    (item): item is PublicKnowledgeResult => item !== undefined,
  )
    ? items
    : undefined;
};

export const readKnowledgeContributionPreparation = (
  value: unknown,
): KnowledgeContributionPreparation | undefined => {
  if (!isRecord(value)) return;
  const proposalId = identity(value.proposalId);
  const label = text(value.label)?.trim();
  const language = text(value.language)?.trim();
  const predicate = text(value.predicate)?.trim();
  const contributionValue =
    typeof value.value === "string"
      ? text(value.value)
      : readKnowledgeStructuredBusinessProfile(value.value);
  const aliases = value.aliases;
  const rights = value.rights;
  if (
    !proposalId ||
    (value.kind !== "service" && value.kind !== "business") ||
    !label ||
    label.length > 500 ||
    !Array.isArray(aliases) ||
    aliases.length > 20 ||
    !aliases.every(
      (alias) => typeof alias === "string" && alias.length <= 500,
    ) ||
    !language ||
    language.length > 35 ||
    !predicate ||
    predicate.length > 500 ||
    !contributionValue ||
    (typeof contributionValue === "string" &&
      contributionValue.length > 200_000) ||
    (value.kind === "business") !== (typeof contributionValue === "object") ||
    !isRecord(rights)
  ) {
    return;
  }
  const retrieve = rights.retrieve;
  const redistribute = rights.redistribute;
  const commercialize = rights.commercialize;
  const train = rights.train;
  const publicAuthorized = rights.publicAuthorized;
  if (
    Object.keys(rights).some(
      (key) =>
        ![
          "retrieve",
          "redistribute",
          "commercialize",
          "train",
          "publicAuthorized",
        ].includes(key),
    ) ||
    typeof retrieve !== "boolean" ||
    typeof redistribute !== "boolean" ||
    typeof commercialize !== "boolean" ||
    typeof train !== "boolean" ||
    typeof publicAuthorized !== "boolean" ||
    publicAuthorized !== false
  ) {
    return;
  }
  return {
    proposalId,
    kind: value.kind,
    label,
    aliases: aliases.map((alias) => String(alias)),
    language,
    predicate,
    value: contributionValue,
    rights: {
      retrieve,
      redistribute,
      commercialize,
      train,
      publicAuthorized: false,
    },
  };
};

export const requestKnowledgeContributionPreparation = (
  action: KnowledgeContributionPreparation,
  idempotencyKey: string,
  fetcher: Fetcher = fetch,
) =>
  fetcher("/api/knowledge/v1/knowledge/contributions/prepare", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": idempotencyKey,
    },
    body: JSON.stringify({
      kind: action.kind,
      label: action.label,
      aliases: action.aliases,
      language: action.language,
      predicate: action.predicate,
      value: action.value,
      attribution: "Contributed through OBARITO conversation",
      rights: action.rights,
      query: action.label.slice(0, 500),
    }),
  });

export type PrivateKnowledgeFileContribution = {
  entityId: string;
  language: string;
  predicate: string;
  file: File;
};

export const requestPrivateKnowledgeFileContribution = (
  input: PrivateKnowledgeFileContribution,
  idempotencyKey: string,
  ifMatch: string,
  fetcher: Fetcher = fetch,
) => {
  const entityId = identity(input.entityId);
  const language = text(input.language)?.trim();
  const predicate = text(input.predicate)?.trim();
  if (
    !entityId ||
    !language ||
    language.length > 35 ||
    !predicate ||
    predicate.length > 500 ||
    input.file.size <= 0 ||
    input.file.size > 10 * 1024 * 1024 ||
    input.file.type.toLocaleLowerCase("en-US").startsWith("audio/")
  ) {
    throw new Error("The private file contribution is invalid.");
  }
  const form = new FormData();
  form.append(
    "metadata",
    JSON.stringify({
      entityId,
      language,
      predicate,
      attribution: "Contributed through OBARITO",
      rights: {
        retrieve: true,
        redistribute: false,
        commercialize: false,
        train: false,
        publicAuthorized: false,
      },
    }),
  );
  form.append("file", input.file, input.file.name);
  return fetcher("/api/knowledge/v1/knowledge/intake/files", {
    method: "POST",
    headers: {
      "idempotency-key": idempotencyKey,
      "if-match": ifMatch,
    },
    body: form,
  });
};

export const requestKnowledgeContributionConsent = (
  contribution: PreparedKnowledgeContribution,
  idempotencyKey: string,
  fetcher: Fetcher = fetch,
) =>
  fetcher(
    `/api/knowledge/v1/knowledge/contributions/${contribution.id}/consent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": idempotencyKey,
        "if-match": contribution.ifMatch,
      },
      body: JSON.stringify({ publicRetrieval: true }),
    },
  );

export const readPublicKnowledgeSearch = (
  value: unknown,
): PublicKnowledgeSearch | undefined => {
  if (!isRecord(value)) return;
  const items = readResults(value.items);
  if (
    !items ||
    (value.nextCursor !== null && typeof value.nextCursor !== "string")
  ) {
    return;
  }
  return {
    items,
    nextCursor: value.nextCursor as string | null,
  };
};

export const readPublicKnowledgeAnswer = (
  value: unknown,
): PublicKnowledgeAnswer | undefined => {
  if (!isRecord(value)) return;
  const answer = text(value.text);
  const citations = readCitations(value.citations);
  const items = readResults(value.items);
  if (answer === undefined || !citations || !items) return;
  return { text: answer, citations, items };
};

export const readPublicKnowledgeComparison = (
  value: unknown,
): PublicKnowledgeComparison | undefined => {
  if (!isRecord(value) || !Array.isArray(value.subjects)) return;
  const subjects = value.subjects.filter(isRecord);
  if (subjects.length !== value.subjects.length || subjects.length > 10) return;
  const citations = readCitations(value.citations) ?? [];
  const selectionEntityId = isRecord(value.selection)
    ? identity(value.selection.entityId)
    : undefined;
  if (value.selection !== undefined && !selectionEntityId) return;
  return {
    subjects,
    ...(value.selected !== undefined ? { selected: value.selected } : {}),
    ...(selectionEntityId
      ? { selection: { entityId: selectionEntityId } }
      : {}),
    citations,
    ...(isRecord(value.facets) ? { facets: value.facets } : {}),
  };
};

export const requestPublicKnowledgeAnswer = (
  query: string,
  language: string,
  fetcher: Fetcher = fetch,
) =>
  fetcher("/api/knowledge/v1/public/knowledge/answer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: query.trim().slice(0, 500),
      language: language.trim().slice(0, 35) || "en",
      limit: 5,
    }),
  });

export const requestPublicKnowledgeComparison = (
  entityIds: readonly string[],
  selectedEntityId: string | undefined,
  language: string,
  fetcher: Fetcher = fetch,
) =>
  fetcher("/api/knowledge/v1/public/knowledge/compare", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      entityIds: entityIds.slice(0, 10),
      ...(selectedEntityId ? { selectedEntityId } : {}),
      language: language.trim().slice(0, 35) || "en",
    }),
  });

export const readPreparedKnowledgeContribution = (
  value: unknown,
): PreparedKnowledgeContribution | undefined => {
  if (
    !isRecord(value) ||
    value.state !== "proposed" ||
    !isRecord(value.contribution) ||
    !isRecord(value.nextAction)
  ) {
    return;
  }
  const id = identity(value.contribution.id);
  const revisionId = identity(value.contribution.revisionId);
  const entityId = identity(value.contribution.entityId);
  const ifMatch = validIfMatch(value.nextAction.ifMatch)
    ? value.nextAction.ifMatch
    : undefined;
  const nextType = text(value.nextAction.type);
  const nextRevisionId = identity(value.nextAction.revisionId);
  if (
    !id ||
    !revisionId ||
    !entityId ||
    !ifMatch ||
    !nextType ||
    !nextRevisionId ||
    nextRevisionId !== revisionId ||
    !isRecord(value.consent) ||
    value.consent.state !== "not_granted" ||
    value.consent.requiredForPublic !== true ||
    (value.contribution.state !== "proposed" &&
      value.contribution.state !== "pending")
  ) {
    return;
  }
  return { id, revisionId, entityId, state: "proposed", ifMatch };
};

export const readContributorItems = (value: unknown) => {
  if (!isRecord(value) || !Array.isArray(value.items)) return;
  const items = value.items.map((item): ContributorItem | undefined => {
    const id = isRecord(item) ? identity(item.id) : undefined;
    if (
      !isRecord(item) ||
      !id ||
      !isRecord(item.entity) ||
      !isRecord(item.utilization)
    ) {
      return;
    }
    const utilization = item.utilization;
    if (
      typeof item.createdAt !== "string" ||
      typeof utilization.count !== "number" ||
      typeof utilization.eligible !== "number" ||
      typeof utilization.excluded !== "number" ||
      typeof utilization.held !== "number"
    ) {
      return;
    }
    const title =
      text(item.entity.label) ??
      text(item.entity.name) ??
      text(item.entity.title) ??
      `Contribution ${id}`;
    const revisionId = isRecord(item.revision)
      ? identity(item.revision.id)
      : identity(item.revisionId);
    const entityId = isRecord(item.entity)
      ? identity(item.entity.id)
      : identity(item.entityId);
    const entityVersion =
      isRecord(item.entity) &&
      typeof item.entity.version === "number" &&
      Number.isInteger(item.entity.version) &&
      Number(item.entity.version) >= 1
        ? Number(item.entity.version)
        : undefined;
    const publicationId = isRecord(item.publication)
      ? identity(item.publication.id)
      : identity(item.publicationId);
    const publicationVersion =
      isRecord(item.publication) &&
      typeof item.publication.version === "number" &&
      Number.isInteger(item.publication.version) &&
      Number(item.publication.version) >= 1
        ? Number(item.publication.version)
        : undefined;
    const ifMatchValue = isRecord(item.operationDescriptor)
      ? text(item.operationDescriptor.ifMatch)
      : isRecord(item.nextAction)
        ? text(item.nextAction.ifMatch)
        : text(item.ifMatch);
    const ifMatch = validIfMatch(ifMatchValue) ? ifMatchValue : undefined;
    const sourceIdCandidates = [
      ...(Array.isArray(item.sourceIds) ? item.sourceIds : []),
      ...(isRecord(item.entity) && Array.isArray(item.entity.sourceIds)
        ? item.entity.sourceIds
        : []),
      ...(Array.isArray(item.claims)
        ? item.claims.flatMap((claim) =>
            isRecord(claim) && Array.isArray(claim.sourceIds)
              ? claim.sourceIds
              : [],
          )
        : []),
    ];
    const sourceIds = [
      ...new Set(
        sourceIdCandidates.filter(
          (sourceId): sourceId is string =>
            typeof sourceId === "string" && identity(sourceId) !== undefined,
        ),
      ),
    ];
    const nextActions = readContributorNextActions(item.nextActions);
    const consentState = isRecord(item.consent)
      ? text(item.consent.state)
      : undefined;
    const correctionState = isRecord(item.correction)
      ? text(item.correction.state)
      : undefined;
    const state = consentState ?? correctionState ?? "proposed";
    const structuredProfile =
      isRecord(item.claim) &&
      readKnowledgeStructuredBusinessProfile(item.claim.value);
    return {
      id,
      ...(entityId ? { entityId } : {}),
      ...(entityVersion ? { entityVersion } : {}),
      ...(publicationId ? { publicationId } : {}),
      ...(publicationVersion ? { publicationVersion } : {}),
      ...(revisionId ? { revisionId } : {}),
      ...(ifMatch ? { ifMatch } : {}),
      state,
      title,
      createdAt: item.createdAt,
      sourceIds,
      nextActions,
      ...(structuredProfile ? { structuredProfile } : {}),
      utilization: {
        count: utilization.count,
        eligible: utilization.eligible,
        excluded: utilization.excluded,
        held: utilization.held,
      },
    };
  });
  return items.every((item): item is ContributorItem => item !== undefined)
    ? items
    : undefined;
};

export type ContributionClaim = {
  predicate: string;
  value: string | KnowledgeStructuredBusinessProfile;
  sourceIds?: string[];
};

export const requestContributionCorrection = async (
  action: ContributorNextAction,
  contributionId: string,
  entityId: string,
  claims: readonly ContributionClaim[],
  reason: string,
  ifMatch: string,
  idempotencyKey: string,
  fetcher: Fetcher = fetch,
) => {
  if (
    !validIdempotencyKey(idempotencyKey) ||
    !validIfMatch(ifMatch)
  ) {
    throw new Error("The correction mutation headers are invalid.");
  }
  if (
    action.authorized !== true ||
    action.operationId !== "correctKnowledgeContribution" ||
    action.method !== "POST" ||
    action.path !== "/v1/knowledge/contributions/prepare" ||
    identity(contributionId) === undefined ||
    identity(entityId) === undefined
  ) {
    throw new Error("The correction action is not authorized.");
  }
  if (
    claims.length !== 1 ||
    claims.some(
      (claim) =>
        claim.predicate.trim().length < 1 ||
        claim.predicate.length > 200 ||
        (typeof claim.value === "string"
          ? claim.value.trim().length < 1 || claim.value.length > 4096
          : readKnowledgeStructuredBusinessProfile(claim.value) === undefined) ||
        (claim.sourceIds !== undefined &&
          (claim.sourceIds.length > 100 ||
            claim.sourceIds.some(
              (sourceId) => identity(sourceId) === undefined,
            ))),
    ) ||
    reason.trim().length < 1 ||
    reason.length > 4000
  ) {
    throw new Error("The correction preview is invalid.");
  }
  const claim = claims[0];
  const preparation = await fetcher(
    "/api/knowledge/v1/knowledge/contributions/prepare",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": idempotencyKey,
        ...(ifMatch ? { "if-match": ifMatch } : {}),
      },
      body: JSON.stringify({
        entityId,
        language: "en",
        predicate: claim.predicate.trim(),
        value:
          typeof claim.value === "string" ? claim.value.trim() : claim.value,
        reason: reason.trim(),
        attribution: "Contributed through OBARITO",
        rights: {
          retrieve: true,
          redistribute: false,
          commercialize: false,
          train: false,
          publicAuthorized: false,
        },
      }),
    },
  );
  if (!preparation.ok) return preparation;
  const prepared = readPreparedKnowledgeContribution(
    await preparation.json().catch(() => undefined),
  );
  if (!prepared) {
    throw new Error("The correction preparation response is invalid.");
  }
  return requestKnowledgeContributionConsent(
    prepared,
    idempotencyKey,
    fetcher,
  );
};

export const requestContributionWithdrawal = async (
  action: ContributorNextAction,
  publicationId: string,
  reason: string,
  ifMatch: string,
  idempotencyKey: string,
  fetcher: Fetcher = fetch,
) => {
  const expectedPath =
    `/v1/knowledge/publications/${encodeURIComponent(publicationId)}/withdraw`;
  if (
    action.authorized !== true ||
    action.operationId !== "withdrawKnowledgeContribution" ||
    action.method !== "POST" ||
    action.path !== expectedPath ||
    identity(publicationId) === undefined ||
    !validIdempotencyKey(idempotencyKey) ||
    !validIfMatch(ifMatch) ||
    reason.trim().length < 1 ||
    reason.length > 4000
  ) {
    throw new Error("The withdrawal action is not authorized.");
  }
  return fetcher(
    `/api/knowledge${action.path}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": idempotencyKey,
        ...(ifMatch ? { "if-match": ifMatch } : {}),
      },
      body: JSON.stringify({
        reason: reason.trim(),
      }),
    },
  );
};
