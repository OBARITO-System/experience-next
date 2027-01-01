import { distanceKm, isGeoCoordinate } from "./geometry.ts";
import type {
  GeocodingProvider,
  GeocodingResult,
  GeoCoordinate,
  GeoPlace,
} from "./model.ts";
import { REGIONAL_PLACES } from "./regional-data.ts";

const normalize = (value: string) =>
  value.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, " ");

const displayName = (place: GeoPlace) =>
  place.names.find((name) => name.language === "en")?.value ??
  place.names[0]?.value ??
  place.id;

const placeById = new Map(REGIONAL_PLACES.map((place) => [place.id, place]));

export const getRegionalPlace = (id: string) => placeById.get(id);

const parentNames = (place: GeoPlace): string[] =>
  place.parentIds.flatMap((parentId) => {
    const parent = placeById.get(parentId);
    return parent ? [displayName(parent), ...parentNames(parent)] : [];
  });

const result = (
  place: GeoPlace,
  matchType: GeocodingResult["matchType"],
  ambiguousCount = 1,
): GeocodingResult => ({
  id: place.id,
  displayName: displayName(place),
  place,
  matchType,
  score: matchType === "exact" ? 1 : matchType === "alias" ? 0.92 : 0.7,
  parentNames: parentNames(place),
  ambiguous: ambiguousCount > 1,
});

const levelSpecificity = (place: GeoPlace) =>
  [
    "country",
    "admin-region",
    "district",
    "subdistrict",
    "municipality",
  ].indexOf(place.level);

const sortedBySpecificity = (places: readonly GeoPlace[]) =>
  [...places].sort(
    (left, right) => levelSpecificity(right) - levelSpecificity(left),
  );

export class RegionalGeocodingProvider implements GeocodingProvider {
  async search(query: string, language: string, signal?: AbortSignal) {
    if (signal?.aborted) throw signal.reason;
    const normalized = normalize(query);
    if (!normalized) return [];
    const matched: {
      place: GeoPlace;
      matchType: GeocodingResult["matchType"];
    }[] = [];
    for (const place of REGIONAL_PLACES) {
      const names = [...place.names, ...place.aliases];
      const exact = names.some(
        (name) =>
          (language === name.language || !language) &&
          normalize(name.value) === normalized,
      );
      const alias =
        !exact && names.some((name) => normalize(name.value) === normalized);
      const partial =
        !exact &&
        !alias &&
        names.some((name) => normalize(name.value).includes(normalized));
      if (exact) matched.push({ place, matchType: "exact" });
      else if (alias) matched.push({ place, matchType: "alias" });
      else if (partial) matched.push({ place, matchType: "partial" });
    }
    const bestScore = Math.max(
      0,
      ...matched.map(({ matchType }) =>
        matchType === "exact" ? 3 : matchType === "alias" ? 2 : 1,
      ),
    );
    const best = matched.filter(({ matchType }) => {
      const score = matchType === "exact" ? 3 : matchType === "alias" ? 2 : 1;
      return score === bestScore;
    });
    return sortedBySpecificity(best.map(({ place }) => place))
      .map((place) =>
        result(
          place,
          best.find((candidate) => candidate.place.id === place.id)!.matchType,
          best.length,
        ),
      )
      .slice(0, 10);
  }

  async reverse(
    coordinate: GeoCoordinate,
    signal?: AbortSignal,
  ): Promise<GeocodingResult | undefined> {
    if (signal?.aborted) throw signal.reason;
    if (!isGeoCoordinate(coordinate)) return;
    const nearest = [...REGIONAL_PLACES]
      .flatMap((place) =>
        place.coordinate
          ? [{ place, distance: distanceKm(coordinate, place.coordinate) }]
          : [],
      )
      .sort(
        (left, right) =>
          left.distance - right.distance ||
          levelSpecificity(right.place) - levelSpecificity(left.place),
      )[0];
    return nearest && nearest.distance <= 50
      ? result(nearest.place, "partial")
      : undefined;
  }

  async children(parentId: string, signal?: AbortSignal) {
    if (signal?.aborted) throw signal.reason;
    const places = REGIONAL_PLACES.filter((place) =>
      place.parentIds.includes(parentId),
    );
    return sortedBySpecificity(places).map((place) => result(place, "exact"));
  }
}

export const regionalGeocodingProvider = new RegionalGeocodingProvider();
