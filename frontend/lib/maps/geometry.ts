import type {
  GeoBoundingBox,
  GeoCoordinate,
  MapSearchRecord,
} from "./model.ts";

const EARTH_RADIUS_KM = 6_371.0088;
const DEGREES_TO_RADIANS = Math.PI / 180;

export const isGeoCoordinate = (value: GeoCoordinate) =>
  Number.isFinite(value.latitude) &&
  value.latitude >= -90 &&
  value.latitude <= 90 &&
  Number.isFinite(value.longitude) &&
  value.longitude >= -180 &&
  value.longitude <= 180;

export const wrapLongitude = (longitude: number) =>
  ((((longitude + 180) % 360) + 360) % 360) - 180;

export const distanceKm = (from: GeoCoordinate, to: GeoCoordinate) => {
  const latitude1 = from.latitude * DEGREES_TO_RADIANS;
  const latitude2 = to.latitude * DEGREES_TO_RADIANS;
  const latitudeDelta =
    (to.latitude - from.latitude) * DEGREES_TO_RADIANS;
  const longitudeDelta =
    wrapLongitude(to.longitude - from.longitude) * DEGREES_TO_RADIANS;
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitude1) *
      Math.cos(latitude2) *
      Math.sin(longitudeDelta / 2) ** 2;
  return (
    EARTH_RADIUS_KM *
    2 *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - Math.min(1, haversine)))
  );
};

export const boundingBoxForRadius = (
  center: GeoCoordinate,
  radiusKm: number,
): GeoBoundingBox => {
  const latitudeDelta = (radiusKm / EARTH_RADIUS_KM) / DEGREES_TO_RADIANS;
  const longitudeScale = Math.max(
    Math.cos(center.latitude * DEGREES_TO_RADIANS),
    0.01,
  );
  const longitudeDelta =
    latitudeDelta / longitudeScale;
  return {
    north: Math.min(90, center.latitude + latitudeDelta),
    south: Math.max(-90, center.latitude - latitudeDelta),
    east: wrapLongitude(center.longitude + longitudeDelta),
    west: wrapLongitude(center.longitude - longitudeDelta),
  };
};

export const containsCoordinate = (
  bbox: GeoBoundingBox,
  coordinate: GeoCoordinate,
) => {
  const longitudeMatches =
    bbox.west <= bbox.east
      ? coordinate.longitude >= bbox.west && coordinate.longitude <= bbox.east
      : coordinate.longitude >= bbox.west ||
        coordinate.longitude <= bbox.east;
  return (
    coordinate.latitude >= bbox.south &&
    coordinate.latitude <= bbox.north &&
    longitudeMatches
  );
};

export const centerOfBoundingBox = (
  bbox: GeoBoundingBox,
): GeoCoordinate => ({
  latitude: (bbox.north + bbox.south) / 2,
  longitude:
    Math.atan2(
      Math.sin(bbox.west * DEGREES_TO_RADIANS) +
        Math.sin(bbox.east * DEGREES_TO_RADIANS),
      Math.cos(bbox.west * DEGREES_TO_RADIANS) +
        Math.cos(bbox.east * DEGREES_TO_RADIANS),
    ) / DEGREES_TO_RADIANS,
});

export const radiusForBoundingBox = (bbox: GeoBoundingBox) => {
  const center = centerOfBoundingBox(bbox);
  return Math.max(
    distanceKm(center, { latitude: bbox.north, longitude: bbox.west }),
    distanceKm(center, { latitude: bbox.north, longitude: bbox.east }),
    distanceKm(center, { latitude: bbox.south, longitude: bbox.west }),
    distanceKm(center, { latitude: bbox.south, longitude: bbox.east }),
  );
};

const searchableText = (record: MapSearchRecord) =>
  [
    record.title,
    record.description,
    ...record.categories,
    ...record.administrativeAreas,
  ]
    .join(" ")
    .toLocaleLowerCase();

export type MapRecordFilter = {
  query?: string;
  category?: string;
  administrativeArea?: string;
  center?: GeoCoordinate;
  radiusKm?: number;
  bbox?: GeoBoundingBox;
  sort?: "relevance" | "distance";
  limit?: number;
};

export const filterMapRecords = (
  records: readonly MapSearchRecord[],
  filter: MapRecordFilter,
) => {
  const query = filter.query
    ?.trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 2)
    .slice(0, 12);
  const category = filter.category?.trim().toLocaleLowerCase();
  const administrativeArea =
    filter.administrativeArea?.trim().toLocaleLowerCase();
  const matching = records.filter((record) => {
    if (
      query?.length &&
      !query.some((term) => searchableText(record).includes(term))
    ) {
      return false;
    }
    if (
      category &&
      !record.categories.some((value) =>
        value.toLocaleLowerCase().includes(category),
      )
    ) {
      return false;
    }
    if (
      administrativeArea &&
      !record.administrativeAreas.some((value) =>
        value.toLocaleLowerCase().includes(administrativeArea),
      )
    ) {
      return false;
    }
    const coordinate = record.location.coordinate;
    if (
      filter.bbox &&
      (!coordinate || !containsCoordinate(filter.bbox, coordinate))
    ) {
      return false;
    }
    if (
      filter.center &&
      filter.radiusKm !== undefined &&
      (!coordinate ||
        distanceKm(filter.center, coordinate) > filter.radiusKm)
    ) {
      return false;
    }
    return true;
  });
  return matching
    .sort((left, right) => {
      if (filter.sort === "distance" && filter.center) {
        const leftDistance = left.location.coordinate
          ? distanceKm(filter.center, left.location.coordinate)
          : Number.POSITIVE_INFINITY;
        const rightDistance = right.location.coordinate
          ? distanceKm(filter.center, right.location.coordinate)
          : Number.POSITIVE_INFINITY;
        if (leftDistance !== rightDistance) {
          return leftDistance - rightDistance;
        }
      }
      return right.relevance - left.relevance;
    })
    .slice(0, filter.limit ?? matching.length);
};

export type MapCluster = {
  id: string;
  coordinate: GeoCoordinate;
  records: MapSearchRecord[];
};

export const selectedClusterId = (
  clusters: readonly MapCluster[],
  selectedRecordId: string | null,
) =>
  selectedRecordId
    ? clusters.find((cluster) =>
        cluster.records.some((record) => record.id === selectedRecordId),
      )?.id
    : undefined;

const unwrapLongitude = (longitude: number, reference: number) =>
  reference + wrapLongitude(longitude - reference);

export const clusterFitCoordinates = (clusters: readonly MapCluster[]) => {
  const coordinates = clusters.flatMap((cluster) =>
    cluster.records.flatMap((record) =>
      record.location.coordinate ? [record.location.coordinate] : [],
    ),
  );
  if (!coordinates.length) return [];
  const reference = coordinates.reduce(
    (center, coordinate) => {
      center.sine +=
        Math.sin(coordinate.longitude * DEGREES_TO_RADIANS) /
        coordinates.length;
      center.cosine +=
        Math.cos(coordinate.longitude * DEGREES_TO_RADIANS) /
        coordinates.length;
      return center;
    },
    { sine: 0, cosine: 0 },
  );
  const referenceLongitude =
    Math.atan2(reference.sine, reference.cosine) / DEGREES_TO_RADIANS;
  return coordinates.map((coordinate) => ({
    ...coordinate,
    longitude: unwrapLongitude(coordinate.longitude, referenceLongitude),
  }));
};

export const clusterMapRecords = (
  records: readonly MapSearchRecord[],
  zoom: number,
  cellPixels = 56,
): MapCluster[] => {
  const scale = 256 * 2 ** Math.max(0, Math.min(zoom, 20));
  const cells = new Map<string, MapSearchRecord[]>();
  for (const record of records) {
    const coordinate = record.location.coordinate;
    if (!coordinate || !isGeoCoordinate(coordinate)) continue;
    const x = ((coordinate.longitude + 180) / 360) * scale;
    const latitude = Math.max(-85.0511, Math.min(85.0511, coordinate.latitude));
    const sinLatitude = Math.sin(latitude * DEGREES_TO_RADIANS);
    const y =
      (0.5 -
        Math.log((1 + sinLatitude) / (1 - sinLatitude)) /
          (4 * Math.PI)) *
      scale;
    const key = `${Math.floor(x / cellPixels)}:${Math.floor(y / cellPixels)}`;
    const group = cells.get(key);
    if (group) group.push(record);
    else cells.set(key, [record]);
  }
  const lastColumn = Math.floor((scale - Number.EPSILON) / cellPixels);
  for (const [key, group] of [...cells.entries()]) {
    const [column, row] = key.split(":").map(Number);
    if (column !== 0) continue;
    const lastKey = `${lastColumn}:${row}`;
    const lastGroup = cells.get(lastKey);
    if (!lastGroup) continue;
    group.push(...lastGroup);
    cells.delete(lastKey);
  }
  return [...cells.values()].map((group) => {
    const center = group.reduce(
      (accumulator, record) => {
        const point = record.location.coordinate!;
        accumulator.latitude += point.latitude / group.length;
        accumulator.sine +=
          Math.sin(point.longitude * DEGREES_TO_RADIANS) / group.length;
        accumulator.cosine +=
          Math.cos(point.longitude * DEGREES_TO_RADIANS) / group.length;
        return accumulator;
      },
      { latitude: 0, sine: 0, cosine: 0 },
    );
    return {
      id: group.map((record) => record.id).sort().join("|"),
      coordinate: {
        latitude: center.latitude,
        longitude: Math.atan2(center.sine, center.cosine) / DEGREES_TO_RADIANS,
      },
      records: group,
    };
  });
};
