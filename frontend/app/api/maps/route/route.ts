import { NextResponse } from "next/server";
import { osmRoadRoutingProvider } from "@/lib/maps/road-routing-provider";

const isCoordinate = (
  value: unknown,
): value is { latitude: number; longitude: number } =>
  typeof value === "object" &&
  value !== null &&
  "latitude" in value &&
  "longitude" in value &&
  typeof value.latitude === "number" &&
  Number.isFinite(value.latitude) &&
  typeof value.longitude === "number" &&
  Number.isFinite(value.longitude) &&
  value.latitude >= -90 &&
  value.latitude <= 90 &&
  value.longitude >= -180 &&
  value.longitude <= 180;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_ROUTE_REQUEST" },
      { status: 400 },
    );
  }
  if (
    typeof body !== "object" ||
    body === null ||
    !("origin" in body) ||
    !("destination" in body) ||
    !isCoordinate(body.origin) ||
    !isCoordinate(body.destination)
  ) {
    return NextResponse.json(
      { code: "INVALID_ROUTE_REQUEST" },
      { status: 400 },
    );
  }
  try {
    const route = await osmRoadRoutingProvider.route(
      body.origin,
      body.destination,
      request.signal,
    );
    return NextResponse.json(route, {
      headers: {
        "cache-control": "private, max-age=60",
      },
    });
  } catch (caught) {
    return NextResponse.json(
      {
        code:
          caught instanceof Error
            ? caught.message.includes("outside")
              ? "ROUTE_OUTSIDE_NETWORK"
              : "ROUTE_UNAVAILABLE"
            : "ROUTE_UNAVAILABLE",
      },
      { status: 422 },
    );
  }
}
