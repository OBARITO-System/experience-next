import { NextRequest, NextResponse } from "next/server";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";

const upstreamUrl = (path: string) => {
  if (!EXPERIENCE_URL) return;
  try {
    return new URL(path, EXPERIENCE_URL).toString();
  } catch {
    return;
  }
};

const ensureSession = async (request: NextRequest) => {
  const existing = request.cookies.get(SESSION_COOKIE)?.value;
  if (existing) return existing;
  const url = upstreamUrl("/api/auth/refresh");
  if (!url) return;
  const response = await fetch(url, {
    method: "POST",
    headers: { accept: JSON_TYPE, "content-type": JSON_TYPE },
    body: "{}",
    redirect: "error",
    signal: request.signal,
  });
  if (!response.ok) return;
  const setCookie =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(
          (value): value is string => typeof value === "string",
        );
  for (const value of setCookie) {
    const pair = value.split(";")[0]?.trim();
    if (!pair?.startsWith(`${SESSION_COOKIE}=`)) continue;
    const token = pair.slice(pair.indexOf("=") + 1);
    if (/^[A-Za-z0-9._~-]{16,4096}$/.test(token)) return token;
  }
};

const proxyHeaders = (request: NextRequest, session: string) =>
  new Headers({
    accept: JSON_TYPE,
    "content-type": JSON_TYPE,
    cookie: `${SESSION_COOKIE}=${session}`,
    origin: new URL(EXPERIENCE_URL!).origin,
  });

const setSessionCookie = (response: NextResponse, session: string) => {
  response.cookies.set(SESSION_COOKIE, session, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
};

export async function GET(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  let session: string | undefined;
  try {
    session = await ensureSession(request);
  } catch {
    return NextResponse.json({ code: "PLATFORM_UNAVAILABLE" }, { status: 503 });
  }
  if (!session) {
    return NextResponse.json(
      { code: "PLATFORM_SESSION_REQUIRED" },
      { status: 401 },
    );
  }
  const search = request.nextUrl.searchParams.get("search")?.trim();
  const cursor = request.nextUrl.searchParams.get("cursor")?.trim();
  const url = upstreamUrl(
    `/api/convos?limit=50&sortBy=updatedAt&sortDirection=desc${
      cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""
    }${search ? `&search=${encodeURIComponent(search)}` : ""}`,
  );
  if (!url) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const upstream = await fetch(url, {
    headers: proxyHeaders(request, session),
    redirect: "error",
    signal: request.signal,
  });
  const body = await upstream.text();
  const response = new NextResponse(body, {
    status: upstream.status,
    headers: { "content-type": "application/json" },
  });
  return setSessionCookie(response, session);
}

export async function POST(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const session = await ensureSession(request);
  if (!session) {
    return NextResponse.json(
      { code: "PLATFORM_SESSION_REQUIRED" },
      { status: 401 },
    );
  }
  const payload = await request.json();
  const conversationId =
    payload &&
    typeof payload === "object" &&
    typeof payload.conversationId === "string"
      ? payload.conversationId
      : undefined;
  const title =
    payload && typeof payload === "object" && typeof payload.title === "string"
      ? payload.title
      : undefined;
  if (!conversationId || !title) {
    return NextResponse.json({ code: "INVALID_REQUEST" }, { status: 400 });
  }
  const url = upstreamUrl("/api/convos/update");
  if (!url) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const upstream = await fetch(url, {
    method: "POST",
    headers: proxyHeaders(request, session),
    body: JSON.stringify({ arg: { conversationId, title } }),
    redirect: "error",
    signal: request.signal,
  });
  const body = await upstream.text();
  const response = new NextResponse(body, {
    status: upstream.status,
    headers: { "content-type": "application/json" },
  });
  return setSessionCookie(response, session);
}

export async function DELETE(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const session = await ensureSession(request);
  if (!session) {
    return NextResponse.json(
      { code: "PLATFORM_SESSION_REQUIRED" },
      { status: 401 },
    );
  }
  const url = upstreamUrl("/api/convos");
  if (!url) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const payload = await request.json().catch(() => ({}));
  const upstream = await fetch(url, {
    method: "DELETE",
    headers: proxyHeaders(request, session),
    body: JSON.stringify(payload),
    redirect: "error",
    signal: request.signal,
  });
  const body = await upstream.text();
  const response = new NextResponse(body, {
    status: upstream.status,
    headers: { "content-type": "application/json" },
  });
  return setSessionCookie(response, session);
}
