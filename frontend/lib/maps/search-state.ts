import type {
  GeoCoordinate,
  MapSearchSort,
} from "./model.ts";

export type MapSearchValues = {
  query: string;
  language: string;
  category: string;
  administrativeArea: string;
  latitude: string;
  longitude: string;
  radiusKm: string;
  sort: MapSearchSort;
};

export const readMapSearchCenter = (
  values: Pick<MapSearchValues, "latitude" | "longitude">,
): GeoCoordinate | undefined => {
  const latitude = Number(values.latitude);
  const longitude = Number(values.longitude);
  if (
    !values.latitude.trim() ||
    !values.longitude.trim() ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return;
  }
  return { latitude, longitude };
};

export const mapSearchValuesEqual = (
  left: MapSearchValues,
  right: MapSearchValues,
) =>
  left.query === right.query &&
  left.language === right.language &&
  left.category === right.category &&
  left.administrativeArea === right.administrativeArea &&
  left.latitude === right.latitude &&
  left.longitude === right.longitude &&
  left.radiusKm === right.radiusKm &&
  left.sort === right.sort;

export const canLoadMoreMapSearch = (
  nextCursor: string | null,
  current: MapSearchValues,
  submitted: MapSearchValues | null,
) =>
  nextCursor !== null &&
  submitted !== null &&
  mapSearchValuesEqual(current, submitted);
