import type {
  GeoPlace,
  MapSearchProvider,
  MapSearchRecord,
} from "./model.ts";
import { filterMapRecords } from "./geometry.ts";

export const FIXTURE_PLACES: GeoPlace[] = [
  {
    id: "bd-chattogram-cumilla",
    level: "district",
    names: [
      { language: "en", value: "Cumilla District" },
      { language: "bn", value: "কুমিল্লা জেলা" },
    ],
    aliases: [
      { language: "en", value: "Comilla" },
      { language: "bn", value: "কুমিল্লা" },
    ],
    parentIds: ["bd-chattogram"],
    ambiguity: "resolved",
    coordinate: { latitude: 23.4607, longitude: 91.1809 },
    remote: false,
  },
  {
    id: "bd-laksam-upazila",
    level: "subdistrict",
    names: [
      { language: "en", value: "Laksam Upazila" },
      { language: "bn", value: "লাকসাম উপজেলা" },
    ],
    aliases: [{ language: "en", value: "Laksam" }],
    parentIds: ["bd-chattogram-cumilla"],
    ambiguity: "resolved",
    coordinate: { latitude: 23.2427, longitude: 91.1195 },
    remote: false,
  },
];

export const FIXTURE_MAP_RECORDS: MapSearchRecord[] = [
  {
    id: "fixture-pump-north",
    publicationId: "fixture-pump-north",
    revisionId: "fixture-pump-north-r2",
    entityId: "fixture-pump-north-entity",
    title: "North pump repair cooperative (fictional fixture)",
    description:
      "Fictional irrigation pump repair record placed at a controlled public coordinate near Laksam.",
    categories: ["pump repair", "agriculture"],
    administrativeAreas: ["Bangladesh", "Chattogram", "Cumilla", "Laksam"],
    location: {
      precision: "approximate",
      visibility: "public",
      coordinate: { latitude: 23.2461, longitude: 91.1216 },
      radiusMeters: 750,
      administrativeAreas: ["Chattogram", "Cumilla", "Laksam"],
    },
    verificationStatus: "reviewed",
    sourceIds: ["fixture-source-pump"],
    relevance: 0.96,
    updatedAt: "2027-01-02T00:00:00Z",
  },
  {
    id: "fixture-wheel-workshop",
    publicationId: "fixture-wheel-workshop",
    revisionId: "fixture-wheel-workshop-r1",
    entityId: "fixture-wheel-workshop-entity",
    title: "Market wheel workshop (fictional fixture)",
    description:
      "Fictional mobile machinery service with public approximate coverage around Cumilla.",
    categories: ["machinery repair", "mobile service"],
    administrativeAreas: ["Bangladesh", "Chattogram", "Cumilla"],
    location: {
      precision: "multiple",
      visibility: "public",
      coordinate: { latitude: 23.4588, longitude: 91.1776 },
      radiusMeters: 1_200,
      administrativeAreas: ["Chattogram", "Cumilla"],
    },
    verificationStatus: "not-formally-verified",
    sourceIds: ["fixture-source-workshop"],
    relevance: 0.91,
    updatedAt: "2027-01-01T00:00:00Z",
  },
  {
    id: "fixture-river-electric",
    publicationId: "fixture-river-electric",
    revisionId: "fixture-river-electric-r3",
    entityId: "fixture-river-electric-entity",
    title: "River electric support (fictional fixture)",
    description:
      "Fictional electrical service with region-only coverage and no public precise coordinate.",
    categories: ["electrical", "home service"],
    administrativeAreas: ["Bangladesh", "Chattogram", "Cumilla", "Nangalkot"],
    location: {
      precision: "region",
      visibility: "public",
      administrativeAreas: ["Chattogram", "Cumilla", "Nangalkot"],
    },
    verificationStatus: "verified-business",
    sourceIds: ["fixture-source-electric"],
    relevance: 0.87,
    updatedAt: "2027-01-02T00:00:00Z",
  },
  {
    id: "fixture-public-help-desk",
    publicationId: "fixture-public-help-desk",
    revisionId: "fixture-public-help-desk-r1",
    entityId: "fixture-public-help-desk-entity",
    title: "Public service help desk (fictional fixture)",
    description:
      "Fictional public help desk at an explicitly publishable coordinate, not a residential location.",
    categories: ["public service", "help desk"],
    administrativeAreas: ["Bangladesh", "Chattogram", "Cumilla"],
    location: {
      precision: "precise",
      visibility: "public",
      coordinate: { latitude: 23.4615, longitude: 91.1801 },
      administrativeAreas: ["Chattogram", "Cumilla"],
    },
    verificationStatus: "reviewed",
    sourceIds: ["fixture-source-public-point"],
    relevance: 0.86,
    updatedAt: "2027-01-02T00:00:00Z",
  },
  {
    id: "fixture-private-gate",
    publicationId: "fixture-private-gate",
    revisionId: "fixture-private-gate-r1",
    entityId: "fixture-private-gate-entity",
    title: "Residential irrigation support (fictional fixture)",
    description:
      "Fictional record with a private location; no coordinate is available to the public map.",
    categories: ["irrigation", "home service"],
    administrativeAreas: ["Bangladesh", "Chattogram", "Cumilla"],
    location: {
      precision: "precise",
      visibility: "private",
      administrativeAreas: ["Chattogram", "Cumilla"],
    },
    verificationStatus: "unverified",
    sourceIds: ["fixture-source-private"],
    relevance: 0.84,
    updatedAt: "2027-01-01T00:00:00Z",
  },
  {
    id: "fixture-remote-advice",
    publicationId: "fixture-remote-advice",
    revisionId: "fixture-remote-advice-r1",
    entityId: "fixture-remote-advice-entity",
    title: "Remote agricultural advice (fictional fixture)",
    description:
      "Fictional remote service that is intentionally not represented by a map pin.",
    categories: ["agriculture", "remote service"],
    administrativeAreas: ["Bangladesh"],
    location: {
      precision: "remote",
      visibility: "public",
      administrativeAreas: ["Bangladesh"],
    },
    verificationStatus: "verified-business",
    sourceIds: ["fixture-source-remote"],
    relevance: 0.8,
    updatedAt: "2027-01-01T00:00:00Z",
  },
];

export const FIXTURE_GEO_OUTPUTS = {
  malformedMissingVisibility: {
    "@type": "GeoCoordinates",
    latitude: 23.2461,
    longitude: 91.1216,
    publicRadiusMeters: 750,
  },
  publicPrecise: {
    "@type": "GeoCoordinates",
    latitude: 23.4615,
    longitude: 91.1801,
    publicRadiusMeters: 100,
    publicVisibility: "public",
    publicPrecision: "precise",
  },
  publicApproximateWithoutPrecision: {
    "@type": "GeoCoordinates",
    latitude: 23.4588,
    longitude: 91.1776,
    publicRadiusMeters: 1_200,
    publicVisibility: "public",
  },
  privateWithoutCoordinates: {
    "@type": "GeoCoordinates",
    publicVisibility: "private",
  },
  malformedPrivateCoordinates: {
    "@type": "GeoCoordinates",
    latitude: 23.2427,
    longitude: 91.1195,
    publicRadiusMeters: 100,
    publicVisibility: "private",
  },
  malformedUnknownVisibility: {
    "@type": "GeoCoordinates",
    latitude: 23.2427,
    longitude: 91.1195,
    publicRadiusMeters: 100,
    publicVisibility: "unknown",
  },
} as const;

export const fixtureMapSearchProvider: MapSearchProvider = {
  async search(request) {
    if (request.sort === "distance" && !request.center) {
      throw new Error("Distance sorting requires a valid search center.");
    }
    return {
      records: filterMapRecords(FIXTURE_MAP_RECORDS, {
        query: request.query,
        category: request.category,
        administrativeArea: request.administrativeArea,
        center: request.center,
        radiusKm: request.radiusKm,
        bbox: request.bbox,
        sort: request.sort,
        limit: request.limit,
      }),
      nextCursor: null,
      source: "fixture",
    };
  },
};
