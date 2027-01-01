import {
  readPublicKnowledgeMapPoint,
  readPublicKnowledgeSearch,
  type PublicKnowledgeResult,
} from "../knowledge-client.ts";
import { publicKnowledgeSearchUrl } from "../knowledge-gateway.ts";
import { filterMapRecords } from "./geometry.ts";
import type {
  GeocodingProvider,
  MapSearchProvider,
  MapSearchRecord,
  MapSearchRequest,
  RoutingProvider,
} from "./model.ts";

const readStringArray = (value: unknown) =>
  Array.isArray(value)
    ? value.slice(0, 20).filter(
        (item): item is string =>
          typeof item === "string" && item.length <= 500,
      )
    : [];

export const mapRecordFromPublicKnowledge = (
  item: PublicKnowledgeResult,
): MapSearchRecord => {
  const point = readPublicKnowledgeMapPoint(item);
  const structured = item.structuredData;
  const serviceType =
    typeof structured.serviceType === "string" &&
    structured.serviceType.length <= 120
      ? structured.serviceType
      : undefined;
  const categories = [
    ...(typeof item.claim.predicate === "string"
      ? [item.claim.predicate]
      : []),
    ...(serviceType ? [serviceType] : []),
    ...readStringArray(structured.categories),
  ];
  const administrativeAreas = readStringArray(structured.areaServed);
  const verificationStatus =
    typeof item.verification.status === "string"
      ? item.verification.status
      : "not-verified";
  return {
    id: item.publicationId,
    publicationId: item.publicationId,
    revisionId: item.citation.revisionId,
    entityId: item.selection.entityId,
    title: item.title,
    description: item.snippet,
    categories: [...new Set(categories)].filter(Boolean),
    administrativeAreas,
    location: point
      ? {
          precision: "approximate",
          visibility: "public",
          coordinate: {
            latitude: point.latitude,
            longitude: point.longitude,
          },
          radiusMeters: point.radiusMeters,
          administrativeAreas,
        }
      : {
          precision: administrativeAreas.length ? "region" : "precise",
          visibility: administrativeAreas.length ? "public" : "private",
          administrativeAreas,
        },
    verificationStatus,
    sourceIds: item.citation.references.map((reference) => reference.id),
    relevance: item.score,
  };
};

export class PublicKnowledgeMapProvider implements MapSearchProvider {
  private readonly fetcher: typeof fetch;

  constructor(fetcher: typeof fetch = fetch) {
    this.fetcher = fetcher;
  }

  async search(request: MapSearchRequest, signal?: AbortSignal) {
    const response = await this.fetcher(
      publicKnowledgeSearchUrl(request.query, request.language, {
        limit: request.limit,
        cursor: request.cursor,
        serviceType: request.category,
        areaServed: request.administrativeArea,
        lat: request.center?.latitude,
        lon: request.center?.longitude,
        radiusKm: request.radiusKm,
      }),
      { signal },
    );
    const body: unknown = await response.json();
    const search = response.ok ? readPublicKnowledgeSearch(body) : undefined;
    if (!search) {
      const code =
        typeof body === "object" &&
        body !== null &&
        "code" in body &&
        typeof body.code === "string"
          ? body.code
          : `SEARCH_FAILED_${response.status}`;
      throw new Error(code);
    }
    return {
      records: filterMapRecords(
        search.items.map(mapRecordFromPublicKnowledge),
        {
          category: request.category,
          administrativeArea: request.administrativeArea,
          center: request.center,
          radiusKm: request.radiusKm,
          bbox: request.bbox,
          sort: request.sort,
          limit: request.limit,
        },
      ),
      nextCursor: search.nextCursor,
      source: "public-search" as const,
    };
  }
}

export const unavailableGeocodingProvider: GeocodingProvider = {
  async search() {
    throw new Error("Geocoding provider is not configured.");
  },
};

export const unavailableRoutingProvider: RoutingProvider = {
  async route() {
    throw new Error(
      "Routing provider is not configured; straight-line distance is not a travel route.",
    );
  },
};
