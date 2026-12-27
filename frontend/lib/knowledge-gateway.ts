const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";

export const validateKnowledgePath = (path: readonly string[]) =>
  path.length > 0 &&
  path.every((part) => /^[A-Za-z0-9._:-]{1,128}$/.test(part));

type KnowledgeProxyOptions = {
  path: readonly string[];
  session: string;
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
    `/api/obarito/knowledge/${path.join("/")}`,
    experienceUrl,
  );
  upstreamUrl.search = new URL(request.url).search;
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
  return fetcher(upstreamUrl, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
    redirect: "error",
    signal: request.signal,
  });
};
