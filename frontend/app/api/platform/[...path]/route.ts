import { NextRequest, NextResponse } from "next/server";
import {
  PLATFORM_ROOTS,
  proxyPlatformResource,
  validatePlatformPath,
} from "../../../../lib/platform-gateway";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";

const ensureSession = async (request: NextRequest) => {
  const existing = request.cookies.get(SESSION_COOKIE)?.value;
  if (existing) return existing;
  if (!EXPERIENCE_URL) return;
  const response = await fetch(new URL("/api/auth/refresh", EXPERIENCE_URL), {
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

const proxy = async (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const { path } = await context.params;
  if (
    !path.length ||
    !PLATFORM_ROOTS.includes(path[0] as (typeof PLATFORM_ROOTS)[number])
  ) {
    return NextResponse.json(
      { code: "INVALID_PLATFORM_PATH" },
      { status: 404 },
    );
  }
  if (!validatePlatformPath(path)) {
    return NextResponse.json(
      { code: "INVALID_PLATFORM_PATH" },
      { status: 400 },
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

  const upstream = await proxyPlatformResource(request, {
    path,
    session,
    experienceUrl: EXPERIENCE_URL,
  });
  const responseBody = await upstream.text();
  const response = new NextResponse(responseBody, {
    status: upstream.status,
    headers: {
      "content-type":
        upstream.headers.get("content-type") ?? "application/json",
    },
  });
  const etag = upstream.headers.get("etag");
  if (etag) response.headers.set("etag", etag);
  response.cookies.set(SESSION_COOKIE, session, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
};

export const GET = (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => proxy(request, context);

export const POST = (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => proxy(request, context);

export const PATCH = (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => proxy(request, context);

export const DELETE = (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => proxy(request, context);
