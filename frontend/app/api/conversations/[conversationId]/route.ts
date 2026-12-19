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
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) {
    return NextResponse.json(
      { code: "PLATFORM_SESSION_REQUIRED" },
      { status: 401 },
    );
  }
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(conversationId)) {
    return NextResponse.json({ code: "INVALID_CONVERSATION" }, { status: 400 });
  }
  const upstream = await fetch(
    new URL(
      `/api/messages/${encodeURIComponent(conversationId)}?sortBy=createdAt&sortDirection=asc&pageSize=200`,
      EXPERIENCE_URL,
    ),
    {
      headers: {
        accept: "application/json",
        cookie: `${SESSION_COOKIE}=${session}`,
        origin: new URL(EXPERIENCE_URL).origin,
      },
      redirect: "error",
      signal: request.signal,
    },
  );
  const body = await upstream.text();
  return new NextResponse(body, {
    status: upstream.status,
    headers: { "content-type": "application/json" },
  });
}
