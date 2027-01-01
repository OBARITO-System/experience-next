import type { GeoBoundingBox } from "./model.ts";

export const serializeSearchBounds = (bounds: GeoBoundingBox) =>
  [
    bounds.west,
    bounds.south,
    bounds.east,
    bounds.north,
  ]
    .map((value) => value.toFixed(5))
    .join(",");

export const parseSearchBounds = (
  value: string | null,
): GeoBoundingBox | undefined => {
  if (!value || value.length > 120) return;
  const parts = value.split(",").map(Number);
  if (
    parts.length !== 4 ||
    !parts.every(Number.isFinite)
  ) {
    return;
  }
  const [west, south, east, north] = parts;
  if (
    west! < -180 ||
    west! > 180 ||
    east! < -180 ||
    east! > 180 ||
    south! < -90 ||
    north! > 90 ||
    north! < south!
  ) {
    return;
  }
  return {
    west: west!,
    south: south!,
    east: east!,
    north: north!,
  };
};
