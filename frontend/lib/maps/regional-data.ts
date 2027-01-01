import type { GeoPlace } from "./model.ts";

export type RegionalDataLicense = {
  id: "ODbL-1.0";
  name: "Open Data Commons Open Database License 1.0";
  url: "https://opendatacommons.org/licenses/odbl/1-0/";
};

export const REGIONAL_DATA = {
  id: "obarito-bd-cumilla-regional-2027-01",
  name: "OBARITO bounded Cumilla regional index",
  version: "1.0",
  scope:
    "Bangladesh, Chattogram Division, Cumilla District, Cumilla municipality, Laksam Upazila",
  license: {
    id: "ODbL-1.0",
    name: "Open Data Commons Open Database License 1.0",
    url: "https://opendatacommons.org/licenses/odbl/1-0/",
  } satisfies RegionalDataLicense,
  provenance:
    "Place centers derived from the official Geofabrik Bangladesh OpenStreetMap PBF snapshot 2026-12-31T23:51:49Z. Coverage radii are editorial visualization radii, not administrative boundaries. No residential addresses are included.",
  coordinatePrecisionMeters: 100,
} as const;

export const REGIONAL_PLACES: GeoPlace[] = [
  {
    id: "bd",
    level: "country",
    names: [
      { language: "en", value: "Bangladesh" },
      { language: "bn", value: "বাংলাদেশ" },
    ],
    aliases: [{ language: "en", value: "BD" }],
    parentIds: [],
    ambiguity: "resolved",
    coordinate: { latitude: 24.4769288, longitude: 90.2934413 },
    remote: false,
  },
  {
    id: "bd-chattogram",
    level: "admin-region",
    names: [
      { language: "en", value: "Chattogram Division" },
      { language: "bn", value: "চট্টগ্রাম বিভাগ" },
    ],
    aliases: [
      { language: "en", value: "Chittagong Division" },
      { language: "en", value: "Chattogram" },
    ],
    parentIds: ["bd"],
    ambiguity: "ambiguous",
    remote: false,
  },
  {
    id: "bd-cumilla-district",
    level: "district",
    names: [
      { language: "en", value: "Cumilla District" },
      { language: "bn", value: "কুমিল্লা জেলা" },
    ],
    aliases: [
      { language: "en", value: "Comilla" },
      { language: "en", value: "Cumilla" },
      { language: "bn", value: "কুমিল্লা" },
    ],
    parentIds: ["bd-chattogram"],
    ambiguity: "ambiguous",
    coordinate: { latitude: 23.4609839, longitude: 91.1812216 },
    remote: false,
    coverageRadiusMeters: 35_000,
  },
  {
    id: "bd-cumilla-city",
    level: "municipality",
    names: [
      { language: "en", value: "Cumilla City" },
      { language: "bn", value: "কুমিল্লা শহর" },
    ],
    aliases: [
      { language: "en", value: "Cumilla" },
      { language: "en", value: "Comilla" },
      { language: "bn", value: "কুমিল্লা" },
    ],
    parentIds: ["bd-cumilla-district"],
    ambiguity: "ambiguous",
    coordinate: { latitude: 23.4609839, longitude: 91.1812216 },
    remote: false,
    coverageRadiusMeters: 12_000,
  },
  {
    id: "bd-laksam-upazila",
    level: "subdistrict",
    names: [
      { language: "en", value: "Laksam Upazila" },
      { language: "bn", value: "লাকসাম উপজেলা" },
    ],
    aliases: [
      { language: "en", value: "Laksam" },
      { language: "bn", value: "লাকসাম" },
    ],
    parentIds: ["bd-cumilla-district"],
    ambiguity: "resolved",
    coordinate: { latitude: 23.2362647, longitude: 91.1198271 },
    remote: false,
    coverageRadiusMeters: 20_000,
  },
];
