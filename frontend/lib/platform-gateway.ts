const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";

export const PLATFORM_ROOTS = [
  "search",
  "economy",
  "contributor",
  "me",
  "preferences",
  "sessions",
  "assets",
  "workspace",
  "memory",
  "tasks",
  "organizations",
  "business",
  "government",
  "trust",
  "service-requests",
  "capabilities",
  "voice",
] as const;

export const validatePlatformPath = (path: readonly string[]) =>
  path.length > 0 &&
  PLATFORM_ROOTS.includes(path[0] as (typeof PLATFORM_ROOTS)[number]) &&
  path.every((part) => /^[A-Za-z0-9._:-]{1,128}$/.test(part));

type PlatformProxyOptions = {
  path: readonly string[];
  session: string;
  experienceUrl: string;
  fetcher?: typeof fetch;
};

export const proxyPlatformResource = async (
  request: Request,
  { path, session, experienceUrl, fetcher = fetch }: PlatformProxyOptions,
) => {
  if (!validatePlatformPath(path)) {
    throw new Error("Invalid platform path.");
  }
  const upstreamUrl = new URL(`/api/platform/${path.join("/")}`, experienceUrl);
  const headers = new Headers({
    accept: JSON_TYPE,
    "content-type": JSON_TYPE,
    cookie: `${SESSION_COOKIE}=${session}`,
    origin: new URL(experienceUrl).origin,
  });
  request.headers.forEach((value, name) => {
    if (name === "idempotency-key" || name === "if-match") {
      headers.set(name, value);
    }
  });
  const body = request.method === "GET" ? undefined : await request.text();
  return fetcher(upstreamUrl, {
    method: request.method,
    headers,
    body,
    redirect: "error",
    signal: request.signal,
  });
};
