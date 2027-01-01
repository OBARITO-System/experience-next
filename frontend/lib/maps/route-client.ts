import type { GeoCoordinate, RouteGeometry, RoutingProvider } from "./model.ts";

const coordinate = (value: unknown): value is GeoCoordinate =>
  typeof value === "object" &&
  value !== null &&
  "latitude" in value &&
  "longitude" in value &&
  typeof value.latitude === "number" &&
  typeof value.longitude === "number" &&
  Number.isFinite(value.latitude) &&
  Number.isFinite(value.longitude);

const readRoute = (value: unknown): RouteGeometry | undefined => {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    !("points" in value) ||
    !("distanceKm" in value) ||
    !("roadDistanceKm" in value) ||
    !("connectorDistanceKm" in value) ||
    !("kind" in value) ||
    !("caveat" in value) ||
    typeof value.id !== "string" ||
    !Array.isArray(value.points) ||
    !value.points.every(coordinate) ||
    typeof value.distanceKm !== "number" ||
    !Number.isFinite(value.distanceKm) ||
    typeof value.roadDistanceKm !== "number" ||
    !Number.isFinite(value.roadDistanceKm) ||
    typeof value.connectorDistanceKm !== "number" ||
    !Number.isFinite(value.connectorDistanceKm) ||
    value.kind !== "road-network" ||
    typeof value.caveat !== "string"
  ) {
    return;
  }
  return {
    id: value.id,
    points: value.points,
    distanceKm: value.distanceKm,
    roadDistanceKm: value.roadDistanceKm,
    connectorDistanceKm: value.connectorDistanceKm,
    kind: value.kind,
    caveat: value.caveat,
    ...("originNodeId" in value && typeof value.originNodeId === "string"
      ? { originNodeId: value.originNodeId }
      : {}),
    ...("destinationNodeId" in value &&
    typeof value.destinationNodeId === "string"
      ? { destinationNodeId: value.destinationNodeId }
      : {}),
  };
};

export class RouteApiProvider implements RoutingProvider {
  private readonly fetcher: typeof fetch;

  constructor(fetcher?: typeof fetch) {
    this.fetcher = fetcher ?? globalThis.fetch.bind(globalThis);
  }

  async route(
    origin: GeoCoordinate,
    destination: GeoCoordinate,
    signal?: AbortSignal,
  ) {
    const response = await this.fetcher("/api/maps/route", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ origin, destination }),
      signal,
    });
    const body: unknown = await response.json();
    const route = response.ok ? readRoute(body) : undefined;
    if (!route) {
      throw new Error(
        typeof body === "object" &&
          body !== null &&
          "code" in body &&
          typeof body.code === "string"
          ? body.code
          : `ROUTE_REQUEST_FAILED_${response.status}`,
      );
    }
    return route;
  }
}

export const routeApiProvider = new RouteApiProvider();
