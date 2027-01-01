const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";
const FORWARDED_QUERY_KEYS = [
  "q",
  "language",
  "limit",
  "cursor",
  "kind",
  "serviceType",
  "areaServed",
  "lat",
  "lon",
  "radiusKm",
] as const;

export type PublicKnowledgeSearchOptions = {
  limit?: number;
  cursor?: string;
  kind?: string;
  serviceType?: string;
  areaServed?: string;
  lat?: number;
  lon?: number;
  radiusKm?: number;
};

export const validateKnowledgePath = (path: readonly string[]) =>
  path.length > 0 &&
  path.every((part) => /^[A-Za-z0-9._:-]{1,128}$/.test(part));

const isPrivateKnowledgeFileIntake = (path: readonly string[]) =>
  path.length === 4 &&
  path[0] === "v1" &&
  path[1] === "knowledge" &&
  path[2] === "intake" &&
  path[3] === "files";

export const publicKnowledgeSearchUrl = (
  query: string,
  language: string,
  options: number | PublicKnowledgeSearchOptions = 10,
) => {
  const settings: PublicKnowledgeSearchOptions =
    typeof options === "number" ? { limit: options } : options;
  const boundedText = (value: string | undefined, length: number) =>
    value?.trim().slice(0, length);
  const params = new URLSearchParams();
  params.set("q", query.trim().slice(0, 500));
  params.set("language", language.trim().slice(0, 35) || "en");
  params.set(
    "limit",
    String(Math.min(50, Math.max(1, Math.trunc(settings.limit ?? 10)))),
  );
  const textFilters = [
    ["cursor", settings.cursor, 64],
    ["kind", settings.kind, 80],
    ["serviceType", settings.serviceType, 120],
    ["areaServed", settings.areaServed, 120],
  ] as const;
  for (const [name, value, max] of textFilters) {
    const bounded = boundedText(value, max);
    if (bounded) params.set(name, bounded);
  }
  for (const [name, value] of [
    ["lat", settings.lat],
    ["lon", settings.lon],
    ["radiusKm", settings.radiusKm],
  ] as const) {
    if (typeof value === "number" && Number.isFinite(value)) {
      params.set(name, String(value));
    }
  }
  return `/api/knowledge/v1/public/knowledge/search?${params.toString()}`;
};

export const isPublicKnowledgePath = (path: readonly string[]) =>
  path[0] === "v1" && path[1] === "public";

export const experienceKnowledgePath = (path: readonly string[]) =>
  path[0] === "v1" && path[1] === "knowledge" ? path.slice(2) : path;

export const resolveKnowledgeSession = (
  path: readonly string[],
  existingSession: string | undefined,
  loadSession: () => Promise<string | undefined>,
) =>
  isPublicKnowledgePath(path)
    ? Promise.resolve(existingSession)
    : loadSession();

type KnowledgeProxyOptions = {
  path: readonly string[];
  session?: string;
  experienceUrl: string;
  fetcher?: typeof fetch;
};

export const proxyKnowledgeResource = async (
  request: Request,
  { path, session, experienceUrl, fetcher = fetch }: KnowledgeProxyOptions,
) => {
  if (!validateKnowledgePath(path)) {
    throw new Error("Invalid knowledge path.");
  }
  const upstreamUrl = new URL(
    `/api/obarito/knowledge/${experienceKnowledgePath(path).join("/")}`,
    experienceUrl,
  );
  const requestUrl = new URL(request.url);
  for (const key of FORWARDED_QUERY_KEYS) {
    for (const value of requestUrl.searchParams.getAll(key)) {
      upstreamUrl.searchParams.append(key, value);
    }
  }
  const headers = new Headers({
    accept: JSON_TYPE,
    origin: new URL(experienceUrl).origin,
  });
  if (session) headers.set("cookie", `${SESSION_COOKIE}=${session}`);
  let body: BodyInit | undefined;
  if (request.method !== "GET") {
    if (isPrivateKnowledgeFileIntake(path)) {
      const contentType = request.headers.get("content-type") ?? "";
      if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
        throw new Error("Knowledge file intake requires multipart form data.");
      }
      headers.set("content-type", contentType);
      body = await request.arrayBuffer();
    } else {
      headers.set("content-type", JSON_TYPE);
      body = await request.text();
    }
    request.headers.forEach((value, name) => {
      if (name === "idempotency-key" || name === "if-match") {
        headers.set(name, value);
      }
    });
  }
  return fetcher(upstreamUrl, {
    method: request.method,
    headers,
    body,
    redirect: "error",
    signal: request.signal,
  });
};
