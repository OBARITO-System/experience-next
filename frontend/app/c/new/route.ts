import { NextResponse } from "next/server";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;

export const GET = () => {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      { code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  return NextResponse.redirect(new URL("/c/new", EXPERIENCE_URL));
};

