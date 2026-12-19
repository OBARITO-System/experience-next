import { NextRequest, NextResponse } from "next/server";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";

export async function POST(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) {
    return NextResponse.json(
      { code: "PLATFORM_SESSION_REQUIRED" },
      { status: 401 },
    );
  }
  const response = await fetch(new URL("/api/auth/logout", EXPERIENCE_URL), {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      cookie: `${SESSION_COOKIE}=${session}`,
      origin: new URL(EXPERIENCE_URL).origin,
    },
    body: "{}",
    redirect: "error",
    signal: request.signal,
  });
  const body = response.status === 204 ? null : await response.text();
  const next =
    body === null
      ? new NextResponse(null, { status: response.status })
      : new NextResponse(body, {
          status: response.status,
          headers: { "content-type": "application/json" },
        });
  if (response.ok) {
    next.cookies.set(SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return next;
}
