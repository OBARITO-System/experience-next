export const PLACE_LEVELS = [
  "country",
  "admin-region",
  "district",
  "subdistrict",
  "municipality",
  "village",
  "neighborhood",
  "landmark",
  "road",
  "address",
  "poi",
  "service-area",
  "location",
] as const;

export type PlaceLevel = (typeof PLACE_LEVELS)[number];

export type GeoCoordinate = {
  latitude: number;
  longitude: number;
};

export type GeoBoundingBox = {
  north: number;
  south: number;
  east: number;
  west: number;
};

export type GeoPlaceName = {
  language: string;
  value: string;
};

export type GeoPlace = {
  id: string;
  level: PlaceLevel;
  names: GeoPlaceName[];
  aliases: GeoPlaceName[];
  parentIds: string[];
  ambiguity: "resolved" | "ambiguous";
  coordinate?: GeoCoordinate;
  remote: boolean;
};

export type LocationVisibility = "public" | "private";
export type LocationPrecision =
  | "precise"
  | "approximate"
  | "region"
  | "remote"
  | "multiple";

export type MapLocation = {
  precision: LocationPrecision;
  visibility: LocationVisibility;
  coordinate?: GeoCoordinate;
  radiusMeters?: number;
  administrativeAreas: string[];
};

export type MapSearchRecord = {
  id: string;
  publicationId: string;
  revisionId: string;
  entityId: string;
  title: string;
  description: string;
  categories: string[];
  administrativeAreas: string[];
  location: MapLocation;
  verificationStatus: string;
  sourceIds: string[];
  relevance: number;
  updatedAt?: string;
};

export type MapSearchSort = "relevance" | "distance";

export type MapSearchRequest = {
  query: string;
  language: string;
  category?: string;
  administrativeArea?: string;
  center?: GeoCoordinate;
  radiusKm?: number;
  bbox?: GeoBoundingBox;
  sort: MapSearchSort;
  limit: number;
  cursor?: string;
};

export type MapSearchResponse = {
  records: MapSearchRecord[];
  nextCursor: string | null;
  source: "public-search" | "fixture";
};

export type MapSearchProvider = {
  search: (
    request: MapSearchRequest,
    signal?: AbortSignal,
  ) => Promise<MapSearchResponse>;
};

export type GeocodingResult = {
  id: string;
  displayName: string;
  place: GeoPlace;
};

export type GeocodingProvider = {
  search: (
    query: string,
    language: string,
    signal?: AbortSignal,
  ) => Promise<GeocodingResult[]>;
};

export type RoutingProvider = {
  route: (
    origin: GeoCoordinate,
    destination: GeoCoordinate,
    signal?: AbortSignal,
  ) => Promise<never>;
};
