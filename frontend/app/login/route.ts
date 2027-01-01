import { NextRequest, NextResponse } from "next/server";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;

export const GET = (request: NextRequest) => {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const path = request.nextUrl.searchParams.get("mode") === "create"
    ? "/c/new"
    : "/login";
  return NextResponse.redirect(new URL(path, EXPERIENCE_URL));
};

