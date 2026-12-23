import { NextRequest, NextResponse } from "next/server";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ conversationId: string }> },
) {
  const { conversationId } = await context.params;
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  let session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) {
    const refresh = await fetch(new URL("/api/auth/refresh", EXPERIENCE_URL), {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: "{}",
      redirect: "error",
      signal: request.signal,
    });
    if (!refresh.ok) {
      return NextResponse.json(
        { code: "PLATFORM_SESSION_REQUIRED" },
        { status: 401 },
      );
    }
    const setCookie =
      typeof refresh.headers.getSetCookie === "function"
        ? refresh.headers.getSetCookie()
        : [refresh.headers.get("set-cookie")].filter(
            (value): value is string => typeof value === "string",
          );
    for (const value of setCookie) {
      const pair = value.split(";")[0]?.trim();
      if (!pair?.startsWith(`${SESSION_COOKIE}=`)) continue;
      const token = pair.slice(pair.indexOf("=") + 1);
      if (/^[A-Za-z0-9._~-]{16,4096}$/.test(token)) session = token;
    }
  }
  if (!session) {
    return NextResponse.json(
      { code: "PLATFORM_SESSION_REQUIRED" },
      { status: 401 },
    );
  }
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(conversationId)) {
    return NextResponse.json({ code: "INVALID_CONVERSATION" }, { status: 400 });
  }
  const cursor = request.nextUrl.searchParams.get("cursor")?.trim();
  const upstreamUrl = new URL(
    `/api/messages/${encodeURIComponent(conversationId)}`,
    EXPERIENCE_URL,
  );
  upstreamUrl.searchParams.set("sortBy", "createdAt");
  upstreamUrl.searchParams.set("sortDirection", "asc");
  upstreamUrl.searchParams.set("pageSize", "200");
  if (cursor) upstreamUrl.searchParams.set("cursor", cursor);
  const upstream = await fetch(upstreamUrl, {
    headers: {
      accept: "application/json",
      cookie: `${SESSION_COOKIE}=${session}`,
      origin: new URL(EXPERIENCE_URL).origin,
    },
    redirect: "error",
    signal: request.signal,
  });
  const body = await upstream.text();
  const response = new NextResponse(body, {
    status: upstream.status,
    headers: { "content-type": "application/json" },
  });
  if (session) {
    response.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return response;
}
