export const CONTRIBUTION_DRAFT_KEY = "obarito:contribution-draft:v1";

export type ContributionDraft = {
  kind: "service" | "business";
  title: string;
  text: string;
  serviceType: string;
  areaServed: string;
  mapEnabled: boolean;
  latitude: string;
  longitude: string;
  radiusMeters: string;
};

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const boundedText = (value: unknown, maxLength: number) =>
  typeof value === "string" && value.length <= maxLength ? value : undefined;

export const readContributionDraft = (
  value: unknown,
): ContributionDraft | undefined => {
  if (
    !record(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "kind",
          "title",
          "text",
          "serviceType",
          "areaServed",
          "mapEnabled",
          "latitude",
          "longitude",
          "radiusMeters",
        ].includes(key),
    ) ||
    (value.kind !== "service" && value.kind !== "business") ||
    typeof value.mapEnabled !== "boolean"
  ) {
    return;
  }
  const title = boundedText(value.title, 500);
  const text = boundedText(value.text, 4096);
  const serviceType = boundedText(value.serviceType, 300);
  const areaServed = boundedText(value.areaServed, 10_000);
  const latitude = boundedText(value.latitude, 64);
  const longitude = boundedText(value.longitude, 64);
  const radiusMeters = boundedText(value.radiusMeters, 64);
  if (
    title === undefined ||
    text === undefined ||
    serviceType === undefined ||
    areaServed === undefined ||
    latitude === undefined ||
    longitude === undefined ||
    radiusMeters === undefined
  ) {
    return;
  }
  return {
    kind: value.kind,
    title,
    text,
    serviceType,
    areaServed,
    mapEnabled: value.mapEnabled,
    latitude,
    longitude,
    radiusMeters,
  };
};
