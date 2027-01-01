"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MapCanvas } from "@/components/maps/map-canvas";
import { fixtureMapSearchProvider } from "@/lib/maps/fixtures";
import {
  centerOfBoundingBox,
  distanceKm,
  radiusForBoundingBox,
} from "@/lib/maps/geometry";
import { GeographicSearchIndex } from "@/lib/maps/index";
import type {
  GeoBoundingBox,
  GeoCoordinate,
  GeocodingResult,
  GeoPlace,
  MapSearchRecord,
  MapSearchResponse,
  MapSearchSort,
  RouteGeometry,
} from "@/lib/maps/model";
import { PublicKnowledgeMapProvider } from "@/lib/maps/providers";
import {
  getRegionalPlace,
  regionalGeocodingProvider,
} from "@/lib/maps/regional-provider";
import { routeApiProvider } from "@/lib/maps/route-client";
import { parseSearchBounds, serializeSearchBounds } from "@/lib/maps/url-state";
import {
  canLoadMoreMapSearch,
  readMapSearchCenter,
  type MapSearchValues,
} from "@/lib/maps/search-state";

const DEFAULT_CENTER: GeoCoordinate = {
  latitude: 23.35,
  longitude: 91.16,
};
const DEFAULT_ZOOM = 9;
const field =
  "min-h-11 rounded-xl border border-[#bccbc0] bg-white px-3 py-2 text-sm text-[#163428] outline-none transition focus:border-[#176b4b] focus:ring-2 focus:ring-[#b9dfca]";
const primaryButton =
  "min-h-11 rounded-xl bg-[#145a40] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#0d4934] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176b4b] disabled:cursor-not-allowed disabled:opacity-50";

type MapView = {
  center: GeoCoordinate;
  zoom: number;
};

const readNumber = (value: string) => {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const initialValues = (): MapSearchValues => ({
  query: "",
  language: "en",
  category: "",
  administrativeArea: "",
  latitude: "",
  longitude: "",
  radiusKm: "25",
  sort: "relevance",
});

const readInitialState = () => {
  const params = new URLSearchParams(window.location.search);
  const demo =
    process.env.NODE_ENV !== "production" && params.get("demo") === "1";
  const latitude = Number(params.get("lat"));
  const longitude = Number(params.get("lon"));
  const mapLatitude = Number(params.get("mapLat"));
  const mapLongitude = Number(params.get("mapLng"));
  const mapZoom = Number(params.get("zoom"));
  const hasMapView =
    params.has("mapLat") &&
    params.has("mapLng") &&
    Number.isFinite(mapLatitude) &&
    Number.isFinite(mapLongitude) &&
    mapLatitude >= -90 &&
    mapLatitude <= 90 &&
    mapLongitude >= -180 &&
    mapLongitude <= 180;
  return {
    demo,
    values: {
      query: params.get("q") ?? (demo ? "pump" : ""),
      language: params.get("language") ?? "en",
      category: params.get("category") ?? "",
      administrativeArea: params.get("area") ?? "",
      latitude:
        Number.isFinite(latitude) && params.has("lat") ? String(latitude) : "",
      longitude:
        Number.isFinite(longitude) && params.has("lon")
          ? String(longitude)
          : "",
      radiusKm: params.get("radiusKm") ?? "25",
      sort: params.get("sort") === "distance" ? "distance" : "relevance",
    } satisfies MapSearchValues,
    selectedId: params.get("selected"),
    selectedPlaceId: params.get("place"),
    searchBounds: parseSearchBounds(params.get("searchBounds")),
    view: hasMapView
      ? {
          center: { latitude: mapLatitude, longitude: mapLongitude },
          zoom:
            Number.isFinite(mapZoom) && mapZoom >= 2 && mapZoom <= 18
              ? mapZoom
              : DEFAULT_ZOOM,
        }
      : { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM },
    restoredView: hasMapView,
  };
};

const publicLocationLabel = (record: MapSearchRecord) => {
  const { location } = record;
  if (location.visibility === "private") return "Private location";
  if (location.precision === "remote") return "Remote service";
  if (location.precision === "multiple") return "Multiple service coverage";
  if (location.precision === "region") return "Administrative region only";
  if (location.precision === "approximate") return "Approximate public area";
  return "Public precise location";
};

const LocationBadge = ({ record }: { record: MapSearchRecord }) => (
  <span
    className={
      record.location.visibility === "private"
        ? "rounded-full bg-[#f4e7eb] px-2.5 py-1 text-xs font-semibold text-[#7d263e]"
        : "rounded-full bg-[#e7f3eb] px-2.5 py-1 text-xs font-semibold text-[#176343]"
    }
  >
    {publicLocationLabel(record)}
  </span>
);

const ResultCard = ({
  record,
  selected,
  center,
  onSelect,
}: {
  record: MapSearchRecord;
  selected: boolean;
  center: GeoCoordinate | undefined;
  onSelect: () => void;
}) => {
  const coordinate = record.location.coordinate;
  const straightLineDistance =
    center && coordinate ? distanceKm(center, coordinate) : undefined;
  return (
    <article
      id={`result-${record.id}`}
      className={`rounded-2xl border p-4 transition ${
        selected
          ? "border-[#176b4b] bg-[#f4faf6] shadow-[0_0_0_2px_#b9dfca]"
          : "border-[#d6e0d8] bg-white"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "location" : undefined}
        className="w-full text-left outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-[#176b4b]"
      >
        <span className="flex items-start justify-between gap-3">
          <span>
            <span className="block text-base font-semibold text-[#173b2b]">
              {record.title}
            </span>
            <span className="mt-1 block text-sm leading-6 text-[#526158]">
              {record.description}
            </span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-[#176b4b]">
            {selected ? "Selected" : "View"}
          </span>
        </span>
      </button>
      <div className="mt-3 flex flex-wrap gap-2">
        <LocationBadge record={record} />
        <span className="rounded-full bg-[#eef2ef] px-2.5 py-1 text-xs font-medium text-[#526158]">
          Business: {record.verificationStatus}
        </span>
        {record.categories.slice(0, 3).map((category) => (
          <span
            key={category}
            className="rounded-full border border-[#d6e0d8] bg-white px-2.5 py-1 text-xs text-[#526158]"
          >
            {category}
          </span>
        ))}
      </div>
      {record.administrativeAreas.length ? (
        <p className="mt-3 text-xs leading-5 text-[#68766d]">
          Coverage: {record.administrativeAreas.join(" · ")}
        </p>
      ) : null}
      {straightLineDistance !== undefined ? (
        <p className="mt-2 text-xs text-[#526158]">
          {straightLineDistance.toFixed(1)} km straight-line from the search
          center
        </p>
      ) : null}
    </article>
  );
};

const LocationPresentation = ({
  record,
  onClose,
}: {
  record: MapSearchRecord;
  onClose: () => void;
}) => (
  <section
    className="rounded-2xl border border-[#b9d5c4] bg-[#f4faf6] p-5"
    aria-labelledby="selected-location-heading"
  >
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-bold tracking-[0.16em] text-[#176b4b] uppercase">
          Selected location
        </p>
        <h2
          id="selected-location-heading"
          className="mt-1 text-lg font-semibold break-words text-[#173b2b]"
        >
          {record.title}
        </h2>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="rounded-lg px-2 py-1 text-sm font-medium text-[#526158] hover:bg-white focus-visible:outline-2 focus-visible:outline-[#176b4b]"
        aria-label="Close selected location"
      >
        Close
      </button>
    </div>
    <p className="mt-3 text-sm leading-6 text-[#526158]">
      {record.description}
    </p>
    <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
      <div>
        <dt className="font-semibold text-[#173b2b]">Location presentation</dt>
        <dd className="mt-1 text-[#526158]">{publicLocationLabel(record)}</dd>
      </div>
      <div>
        <dt className="font-semibold text-[#173b2b]">Business verification</dt>
        <dd className="mt-1 text-[#526158]">{record.verificationStatus}</dd>
      </div>
      <div>
        <dt className="font-semibold text-[#173b2b]">Coverage</dt>
        <dd className="mt-1 text-[#526158]">
          {record.location.administrativeAreas.join(", ") || "Not published"}
        </dd>
      </div>
      <div>
        <dt className="font-semibold text-[#173b2b]">Public record</dt>
        <dd className="mt-1 text-xs break-all text-[#526158]">
          Revision {record.revisionId}
        </dd>
      </div>
    </dl>
    {record.location.visibility === "public" &&
    record.location.coordinate &&
    record.location.precision === "precise" ? (
      <p className="mt-4 rounded-xl bg-white p-3 text-xs leading-5 text-[#526158]">
        Explicitly published public point:{" "}
        {record.location.coordinate.latitude.toFixed(4)},{" "}
        {record.location.coordinate.longitude.toFixed(4)}. This is a public
        service point, not a private residential address.
      </p>
    ) : record.location.visibility === "public" &&
      record.location.coordinate &&
      record.location.radiusMeters ? (
      <p className="mt-4 rounded-xl bg-white p-3 text-xs leading-5 text-[#526158]">
        Public approximate center:{" "}
        {record.location.coordinate.latitude.toFixed(3)},{" "}
        {record.location.coordinate.longitude.toFixed(3)} · public radius{" "}
        {record.location.radiusMeters} m. This is coverage information, not a
        residential address.
      </p>
    ) : (
      <p className="mt-4 rounded-xl bg-white p-3 text-xs leading-5 text-[#526158]">
        No private coordinate is included in this public presentation.
      </p>
    )}
  </section>
);

export function MapsPage() {
  const [values, setValues] = useState<MapSearchValues>(initialValues);
  const [submittedValues, setSubmittedValues] =
    useState<MapSearchValues | null>(null);
  const [records, setRecords] = useState<MapSearchRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeMatches, setPlaceMatches] = useState<GeocodingResult[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<GeoPlace | null>(null);
  const [childPlaces, setChildPlaces] = useState<GeocodingResult[]>([]);
  const [route, setRoute] = useState<RouteGeometry | null>(null);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeError, setPlaceError] = useState("");
  const [view, setView] = useState<MapView>({
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
  });
  const [displayBounds, setDisplayBounds] = useState<GeoBoundingBox | null>(
    null,
  );
  const [searchBounds, setSearchBounds] = useState<GeoBoundingBox | null>(null);
  const [fitToResults, setFitToResults] = useState(true);
  const [demo, setDemo] = useState(false);
  const [source, setSource] =
    useState<MapSearchResponse["source"]>("public-search");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [initialized, setInitialized] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const routeAbortRef = useRef<AbortController | null>(null);
  const indexRef = useRef(new GeographicSearchIndex());
  const latestRef = useRef({
    values,
    selectedId,
    view,
    demo,
    searchBounds,
    selectedPlaceId: selectedPlace?.id ?? null,
  });
  latestRef.current = {
    values,
    selectedId,
    view,
    demo,
    searchBounds,
    selectedPlaceId: selectedPlace?.id ?? null,
  };

  const invalidateRoute = () => {
    if (routeAbortRef.current) {
      routeAbortRef.current.abort();
      routeAbortRef.current = null;
      setPlaceLoading(false);
    }
    setRoute(null);
  };

  const writeUrl = (
    searchValues: MapSearchValues,
    selected: string | null,
    mapView: MapView,
    fixtureMode: boolean,
    requestedBounds: GeoBoundingBox | null,
    selectedPlaceId: string | null = selectedPlace?.id ?? null,
  ) => {
    const params = new URLSearchParams();
    if (fixtureMode) params.set("demo", "1");
    if (searchValues.query.trim()) params.set("q", searchValues.query.trim());
    if (searchValues.language) params.set("language", searchValues.language);
    if (searchValues.category) params.set("category", searchValues.category);
    if (searchValues.administrativeArea) {
      params.set("area", searchValues.administrativeArea);
    }
    if (searchValues.latitude) params.set("lat", searchValues.latitude);
    if (searchValues.longitude) params.set("lon", searchValues.longitude);
    if (searchValues.radiusKm) params.set("radiusKm", searchValues.radiusKm);
    if (searchValues.sort !== "relevance")
      params.set("sort", searchValues.sort);
    if (selected) params.set("selected", selected);
    if (selectedPlaceId) params.set("place", selectedPlaceId);
    if (requestedBounds) {
      params.set("searchBounds", serializeSearchBounds(requestedBounds));
    }
    params.set("mapLat", mapView.center.latitude.toFixed(5));
    params.set("mapLng", mapView.center.longitude.toFixed(5));
    params.set("zoom", String(Math.round(mapView.zoom)));
    window.history.replaceState(null, "", `/maps?${params.toString()}`);
  };

  const search = async (
    searchValues: MapSearchValues,
    options: {
      fixtureMode?: boolean;
      preserveView?: boolean;
      selectedId?: string | null;
      mapView?: MapView;
      cursor?: string;
      append?: boolean;
      searchBounds?: GeoBoundingBox | null;
    } = {},
  ) => {
    if (!searchValues.query.trim()) return;
    invalidateRoute();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    const formCenter = readMapSearchCenter(searchValues);
    const radiusKm = readNumber(searchValues.radiusKm);
    const requestedBbox = options.searchBounds ?? null;
    const bboxRadius = requestedBbox
      ? radiusForBoundingBox(requestedBbox)
      : undefined;
    const center = requestedBbox
      ? centerOfBoundingBox(requestedBbox)
      : formCenter;
    const provider =
      (options.fixtureMode ?? demo)
        ? fixtureMapSearchProvider
        : new PublicKnowledgeMapProvider();
    try {
      if (searchValues.sort === "distance" && !center) {
        throw new Error("Distance sorting requires a valid search center.");
      }
      const response = await provider.search(
        {
          query: searchValues.query.trim(),
          language: searchValues.language,
          category: searchValues.category || undefined,
          administrativeArea: searchValues.administrativeArea || undefined,
          center,
          radiusKm:
            requestedBbox && bboxRadius !== undefined && bboxRadius <= 2_000
              ? bboxRadius
              : requestedBbox
                ? undefined
                : radiusKm !== undefined && radiusKm >= 0
                  ? radiusKm
                  : undefined,
          bbox: requestedBbox ?? undefined,
          sort: searchValues.sort,
          limit: 50,
          cursor: options.cursor,
        },
        controller.signal,
      );
      if (options.append) {
        indexRef.current.apply({ upsert: response.records, withdrawnIds: [] });
      } else {
        indexRef.current.replace(response.records);
      }
      const visibleRecords = indexRef.current.snapshot();
      setRecords(visibleRecords);
      setSubmittedValues({ ...searchValues });
      setNextCursor(response.nextCursor);
      setSource(response.source);
      setSearchBounds(requestedBbox);
      setFitToResults(!options.preserveView && !options.append);
      const nextView = options.mapView ?? view;
      const previousSelected = options.selectedId ?? selectedId;
      const selectedStillVisible = visibleRecords.some(
        (record) => record.id === previousSelected,
      );
      const nextSelected = selectedStillVisible ? previousSelected : null;
      setSelectedId(nextSelected);
      writeUrl(
        searchValues,
        nextSelected,
        nextView,
        options.fixtureMode ?? demo,
        requestedBbox,
      );
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(
          caught instanceof Error
            ? `Search unavailable: ${caught.message}`
            : "Search is unavailable.",
        );
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const searchRef = useRef(search);
  searchRef.current = search;

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const initial = readInitialState();
      setValues(initial.values);
      setSelectedId(initial.selectedId);
      setSelectedPlace(
        initial.selectedPlaceId
          ? (getRegionalPlace(initial.selectedPlaceId) ?? null)
          : null,
      );
      setView(initial.view);
      setSearchBounds(initial.searchBounds ?? null);
      setFitToResults(!initial.restoredView);
      setDemo(initial.demo);
      setInitialized(true);
      if (initial.values.query) {
        void searchRef.current(initial.values, {
          fixtureMode: initial.demo,
          preserveView: initial.restoredView,
          selectedId: initial.selectedId,
          mapView: initial.view,
          searchBounds: initial.searchBounds ?? null,
        });
      }
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
      routeAbortRef.current?.abort();
    };
  }, []);

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedId),
    [records, selectedId],
  );
  const searchCenter = readMapSearchCenter(values);
  const distanceNeedsCenter =
    values.sort === "distance" && searchCenter === undefined;
  const loadMoreValues = canLoadMoreMapSearch(
    nextCursor,
    values,
    submittedValues,
  )
    ? submittedValues
    : null;

  const editValues = (
    update: (current: MapSearchValues) => MapSearchValues,
  ) => {
    setNextCursor(null);
    setSubmittedValues(null);
    setValues(update);
  };

  const choosePlace = async (match: GeocodingResult) => {
    invalidateRoute();
    setSelectedPlace(match.place);
    setPlaceMatches([]);
    setPlaceQuery(match.displayName);
    const children = await regionalGeocodingProvider.children(match.place.id);
    setChildPlaces(children);
    if (match.place.coordinate) {
      const nextView = {
        center: match.place.coordinate,
        zoom: match.place.level === "subdistrict" ? 11 : 9,
      };
      setView(nextView);
      setFitToResults(false);
      writeUrl(
        values,
        selectedId,
        nextView,
        demo,
        searchBounds,
        match.place.id,
      );
    }
  };

  const geocodePlace = async () => {
    invalidateRoute();
    setPlaceLoading(true);
    setPlaceError("");
    try {
      const matches = await regionalGeocodingProvider.search(
        placeQuery,
        values.language,
      );
      setPlaceMatches(matches);
      if (!matches.length) {
        setPlaceError(
          "No place in the bounded regional index matched that name.",
        );
      }
    } catch {
      setPlaceError("The regional place index is unavailable.");
    } finally {
      setPlaceLoading(false);
    }
  };

  const reverseMapCenter = async () => {
    setPlaceLoading(true);
    setPlaceError("");
    try {
      const match = await regionalGeocodingProvider.reverse(view.center);
      if (!match) {
        setPlaceError("No regional place matched this map center.");
        return;
      }
      await choosePlace(match);
    } catch {
      setPlaceError("Reverse geocoding is unavailable.");
    } finally {
      setPlaceLoading(false);
    }
  };

  const searchNearSelectedPlace = () => {
    if (!selectedPlace?.coordinate) return;
    const areaName =
      selectedPlace.aliases.find((alias) => alias.language === "en")?.value ??
      selectedPlace.names.find((name) => name.language === "en")?.value ??
      values.administrativeArea;
    const nextValues = {
      ...values,
      latitude: selectedPlace.coordinate.latitude.toFixed(5),
      longitude: selectedPlace.coordinate.longitude.toFixed(5),
      administrativeArea: areaName,
      sort: "distance" as const,
    };
    editValues(() => nextValues);
    void search(nextValues);
  };

  const showRegionalRoute = async () => {
    const destination = selectedRecord?.location.coordinate;
    const origin = selectedPlace?.coordinate;
    if (!destination || !origin) return;
    invalidateRoute();
    const controller = new AbortController();
    routeAbortRef.current = controller;
    setPlaceLoading(true);
    setPlaceError("");
    try {
      const nextRoute = await routeApiProvider.route(
        origin,
        destination,
        controller.signal,
      );
      if (!controller.signal.aborted && routeAbortRef.current === controller) {
        setRoute(nextRoute);
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        setPlaceError(
          caught instanceof Error
            ? caught.message
            : "Regional route unavailable.",
        );
      }
    } finally {
      if (routeAbortRef.current === controller) {
        routeAbortRef.current = null;
        setPlaceLoading(false);
      }
    }
  };

  const selectRecord = (id: string) => {
    invalidateRoute();
    setSelectedId(id);
    writeUrl(values, id, view, demo, searchBounds, selectedPlace?.id ?? null);
    window.requestAnimationFrame(() =>
      document
        .getElementById(`result-${id}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
  };

  const updateView = (nextView: MapView, nextBounds: GeoBoundingBox) => {
    setView(nextView);
    setDisplayBounds(nextBounds);
    setFitToResults(false);
    const current = latestRef.current;
    writeUrl(
      current.values,
      current.selectedId,
      nextView,
      current.demo,
      current.searchBounds,
      current.selectedPlaceId,
    );
  };

  const setSearchCenterToView = () => {
    const nextValues = {
      ...values,
      latitude: view.center.latitude.toFixed(5),
      longitude: view.center.longitude.toFixed(5),
      sort: "distance" as const,
    };
    editValues(() => nextValues);
    writeUrl(nextValues, selectedId, view, demo, searchBounds);
  };

  return (
    <main className="min-h-dvh bg-[#f7faf7] text-[#163428]">
      <header className="border-b border-[#d6e0d8] bg-white">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-4 px-4 py-4 sm:px-7">
          <a
            href="/"
            className="text-sm font-black tracking-[0.18em] text-[#145a40] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#176b4b]"
          >
            OBARITO
          </a>
          <nav
            aria-label="Experience navigation"
            className="flex gap-4 text-sm"
          >
            <a href="/search" className="text-[#526158] hover:text-[#145a40]">
              Structured search
            </a>
            <a href="/" className="text-[#526158] hover:text-[#145a40]">
              Conversation
            </a>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8">
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="max-w-3xl">
            <p className="text-xs font-bold tracking-[0.18em] text-[#176b4b] uppercase">
              Public geographic search
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#102e21] sm:text-4xl">
              Find services without exposing private locations
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#526158] sm:text-base">
              Search the same reviewed business records as OBARITO. Map points
              appear only for explicitly public coverage, while region-only,
              remote, multiple-area, and private locations stay distinct.
            </p>
          </div>
          {demo ? (
            <span className="w-fit rounded-full border border-[#e5bd78] bg-[#fff7e8] px-3 py-1.5 text-xs font-semibold text-[#805718]">
              Development-only fictional fixture
            </span>
          ) : process.env.NODE_ENV !== "production" ? (
            <a
              href="/maps?demo=1&q=pump"
              className="w-fit text-sm font-semibold text-[#176b4b] underline underline-offset-4"
            >
              Open development-only fixture
            </a>
          ) : null}
        </section>

        <section className="mt-6 grid gap-4 rounded-2xl border border-[#d6e0d8] bg-white p-4 shadow-sm lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <form
            className="grid content-start gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void geocodePlace();
            }}
          >
            <div>
              <p className="text-xs font-bold tracking-[0.16em] text-[#176b4b] uppercase">
                Regional place index
              </p>
              <h2 className="mt-1 text-lg font-semibold text-[#173b2b]">
                Find a real public area
              </h2>
              <p className="mt-1 text-xs leading-5 text-[#68766d]">
                ODbL/OSM bounded index for Bangladesh, Chattogram, Cumilla, and
                Laksam. Names are matched locally without a public geocoder.
              </p>
            </div>
            <label className="grid gap-1.5">
              <span className="sr-only">Place name</span>
              <input
                className={field}
                value={placeQuery}
                onChange={(event) => {
                  setPlaceQuery(event.target.value);
                  setPlaceMatches([]);
                }}
                placeholder="Cumilla, Comilla, কুমিল্লা, Laksam"
                maxLength={120}
                required
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className={primaryButton}
                type="submit"
                disabled={placeLoading}
              >
                {placeLoading ? "Locating…" : "Find place"}
              </button>
              <button
                type="button"
                onClick={() => void reverseMapCenter()}
                disabled={placeLoading}
                className="min-h-11 rounded-xl border border-[#b9c9bd] bg-white px-4 py-2 text-sm font-semibold text-[#176b4b] hover:bg-[#f4faf6] disabled:opacity-50"
              >
                Identify map center
              </button>
            </div>
          </form>

          <div aria-live="polite" className="space-y-3">
            {placeError ? (
              <p
                className="rounded-xl bg-[#fff2f5] p-3 text-sm text-[#7d263e]"
                role="alert"
              >
                {placeError}
              </p>
            ) : null}
            {placeMatches.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {placeMatches.map((match) => (
                  <li key={match.place.id}>
                    <button
                      type="button"
                      onClick={() => void choosePlace(match)}
                      className="min-h-16 w-full rounded-xl border border-[#d6e0d8] bg-[#f7faf7] p-3 text-left hover:border-[#176b4b] focus-visible:outline-2 focus-visible:outline-[#176b4b]"
                    >
                      <span className="block font-semibold text-[#173b2b]">
                        {match.displayName}
                      </span>
                      <span className="mt-1 block text-xs text-[#68766d]">
                        {match.place.level}
                        {match.ambiguous ? " · ambiguous name" : ""}
                        {match.parentNames[0]
                          ? ` · ${match.parentNames[0]}`
                          : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {selectedPlace ? (
              <div className="rounded-xl border border-[#b9d5c4] bg-[#f4faf6] p-4">
                <p className="font-semibold text-[#173b2b]">
                  {selectedPlace.names[0]?.value}
                </p>
                <p className="mt-1 text-xs text-[#68766d]">
                  {selectedPlace.level} · public administrative reference
                  {selectedPlace.coordinate
                    ? ` · ${selectedPlace.coordinate.latitude.toFixed(3)}, ${selectedPlace.coordinate.longitude.toFixed(3)}`
                    : ""}
                  {selectedPlace.coverageRadiusMeters
                    ? ` · ${(selectedPlace.coverageRadiusMeters / 1000).toFixed(
                        0,
                      )} km visual coverage radius, not a boundary`
                    : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={searchNearSelectedPlace}
                    disabled={loading || !selectedPlace.coordinate}
                    className="rounded-lg bg-[#145a40] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Search nearby services
                  </button>
                  <button
                    type="button"
                    onClick={() => void showRegionalRoute()}
                    disabled={
                      placeLoading ||
                      !selectedRecord?.location.coordinate ||
                      !selectedPlace.coordinate
                    }
                    className="rounded-lg border border-[#b9c9bd] bg-white px-3 py-2 text-xs font-semibold text-[#176b4b] disabled:opacity-50"
                  >
                    Show OSM road route
                  </button>
                </div>
                {childPlaces.length ? (
                  <div className="mt-3">
                    <p className="text-xs font-semibold text-[#526158]">
                      Administrative children
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {childPlaces.map((child) => (
                        <button
                          key={child.place.id}
                          type="button"
                          onClick={() => void choosePlace(child)}
                          className="rounded-full border border-[#b9c9bd] bg-white px-3 py-1.5 text-xs text-[#176b4b]"
                        >
                          {child.displayName}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {route ? (
                  <div className="mt-3 rounded-lg bg-white p-3 text-xs leading-5 text-[#526158]">
                    <p className="font-semibold text-[#315f8c]">
                      OSM road-network distance:{" "}
                      {route.roadDistanceKm.toFixed(1)} km
                    </p>
                    <p className="mt-1">
                      Endpoint connectors:{" "}
                      {route.connectorDistanceKm.toFixed(1)} km · combined
                      geometric distance: {route.distanceKm.toFixed(1)} km
                    </p>
                    <p className="mt-1">{route.caveat}</p>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-[#d6e0d8] p-4 text-sm text-[#68766d]">
                Choose a place to center the map, discover its children, search
                nearby public services, or draw a bounded OSM road route to a
                selected public location.
              </p>
            )}
          </div>
        </section>

        <form
          className="mt-6 grid gap-4 rounded-2xl border border-[#d6e0d8] bg-white p-4 shadow-sm md:grid-cols-12 md:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void search(values);
          }}
        >
          <label className="grid gap-1.5 md:col-span-6">
            <span className="text-sm font-medium">Describe the need</span>
            <input
              className={field}
              value={values.query}
              onChange={(event) =>
                editValues((current) => ({
                  ...current,
                  query: event.target.value,
                }))
              }
              placeholder="Pump repair near Laksam"
              maxLength={500}
              required
              autoComplete="off"
            />
          </label>
          <label className="grid gap-1.5 md:col-span-3">
            <span className="text-sm font-medium">Category</span>
            <input
              className={field}
              value={values.category}
              onChange={(event) =>
                editValues((current) => ({
                  ...current,
                  category: event.target.value,
                }))
              }
              placeholder="pump repair"
              maxLength={120}
            />
          </label>
          <label className="grid gap-1.5 md:col-span-3">
            <span className="text-sm font-medium">Administrative area</span>
            <input
              className={field}
              value={values.administrativeArea}
              onChange={(event) =>
                editValues((current) => ({
                  ...current,
                  administrativeArea: event.target.value,
                }))
              }
              placeholder="Laksam"
              maxLength={120}
            />
          </label>

          <details className="md:col-span-12" open>
            <summary className="cursor-pointer text-sm font-semibold text-[#176b4b]">
              Distance and sorting
            </summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">Center latitude</span>
                <input
                  className={field}
                  type="number"
                  min={-90}
                  max={90}
                  step="any"
                  value={values.latitude}
                  onChange={(event) =>
                    editValues((current) => ({
                      ...current,
                      latitude: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">Center longitude</span>
                <input
                  className={field}
                  type="number"
                  min={-180}
                  max={180}
                  step="any"
                  value={values.longitude}
                  onChange={(event) =>
                    editValues((current) => ({
                      ...current,
                      longitude: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">Radius (km)</span>
                <input
                  className={field}
                  type="number"
                  min={0}
                  max={2000}
                  step="any"
                  value={values.radiusKm}
                  onChange={(event) =>
                    editValues((current) => ({
                      ...current,
                      radiusKm: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">Order results</span>
                <select
                  className={field}
                  value={values.sort}
                  onChange={(event) =>
                    editValues((current) => ({
                      ...current,
                      sort: event.target.value as MapSearchSort,
                    }))
                  }
                >
                  <option value="relevance">Relevance</option>
                  <option value="distance">Straight-line distance</option>
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={setSearchCenterToView}
                  className="min-h-11 w-full rounded-xl border border-[#b9c9bd] bg-[#f7faf7] px-3 py-2 text-xs font-semibold text-[#176b4b] hover:bg-[#eef6f0]"
                >
                  Use map center
                </button>
              </div>
            </div>
          </details>

          <div className="flex flex-wrap gap-2 md:col-span-12">
            <button
              type="submit"
              className={primaryButton}
              disabled={loading || distanceNeedsCenter}
            >
              {loading ? "Searching…" : "Search public services"}
            </button>
            <button
              type="button"
              onClick={() =>
                void search(values, { searchBounds: displayBounds })
              }
              disabled={loading || !displayBounds}
              className="min-h-11 rounded-xl border border-[#b9c9bd] bg-white px-4 py-2 text-sm font-semibold text-[#176b4b] hover:bg-[#f4faf6] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Search visible map area
            </button>
            <label className="ml-auto grid gap-1">
              <span className="sr-only">Language</span>
              <input
                className={`${field} w-24`}
                value={values.language}
                onChange={(event) =>
                  editValues((current) => ({
                    ...current,
                    language: event.target.value,
                  }))
                }
                aria-label="Language"
                maxLength={35}
              />
            </label>
          </div>
          {distanceNeedsCenter ? (
            <p className="text-xs text-[#7d263e] md:col-span-12" role="status">
              Distance ordering needs valid center coordinates. Choose “Use map
              center” or provide both coordinates before searching.
            </p>
          ) : null}
        </form>

        {error ? (
          <div
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#efccd4] bg-[#fff2f5] p-4 text-sm text-[#7d263e]"
            role="alert"
          >
            <span>{error} The last results remain available below.</span>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => void search(values)}
                className="font-semibold underline underline-offset-4"
              >
                Retry
              </button>
              {!demo && process.env.NODE_ENV !== "production" ? (
                <a
                  href={`/maps?demo=1&q=${encodeURIComponent(values.query || "pump")}`}
                  className="font-semibold underline underline-offset-4"
                >
                  Use isolated fixture
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex items-center justify-between gap-4">
          <p
            className="text-sm text-[#526158]"
            role="status"
            aria-live="polite"
          >
            {loading
              ? "Updating results…"
              : `${records.length} result${records.length === 1 ? "" : "s"} · ${records.filter((record) => record.location.coordinate).length} mappable`}
          </p>
          <p className="text-xs text-[#68766d]">
            Source:{" "}
            {source === "fixture"
              ? "development-only fictional fixture"
              : "public Search"}
            {loadMoreValues ? " · more available" : ""}
          </p>
        </div>

        <div className="mt-3 grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(24rem,0.65fr)]">
          {initialized ? (
            <MapCanvas
              records={records}
              selectedId={selectedId}
              focusedPlace={selectedPlace}
              route={route}
              view={view}
              fitToResults={fitToResults}
              onSelect={selectRecord}
              onViewChange={updateView}
            />
          ) : (
            <div
              className="flex h-[360px] items-center justify-center rounded-2xl border border-[#d6e0d8] bg-[#eef5ef] text-sm text-[#526158] sm:h-[460px] xl:h-[580px]"
              role="status"
            >
              Restoring map state
            </div>
          )}
          <div className="space-y-4" aria-label="Accessible map results">
            {selectedRecord ? (
              <LocationPresentation
                record={selectedRecord}
                onClose={() => {
                  setSelectedId(null);
                  writeUrl(values, null, view, demo, searchBounds);
                }}
              />
            ) : null}
            <section
              className="space-y-3 xl:max-h-[580px] xl:overflow-y-auto xl:pr-2"
              aria-label="Search results"
            >
              {records.map((record) => (
                <ResultCard
                  key={record.id}
                  record={record}
                  selected={record.id === selectedId}
                  center={searchCenter}
                  onSelect={() => selectRecord(record.id)}
                />
              ))}
              {!loading && records.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#b9c9bd] bg-white p-7 text-center">
                  <h2 className="font-semibold text-[#173b2b]">
                    No public results to display
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[#526158]">
                    Try a broader category or area. Private locations are never
                    inferred from nearby public records.
                  </p>
                </div>
              ) : null}
              {loadMoreValues && nextCursor ? (
                <button
                  type="button"
                  className={`${primaryButton} w-full`}
                  disabled={loading}
                  onClick={() =>
                    void search(loadMoreValues, {
                      cursor: nextCursor,
                      append: true,
                      preserveView: true,
                      searchBounds,
                    })
                  }
                >
                  {loading ? "Loading…" : "Load more public results"}
                </button>
              ) : null}
            </section>
          </div>
        </div>

        <footer className="mt-8 border-t border-[#d6e0d8] pt-5 text-xs leading-5 text-[#68766d]">
          Search distances remain straight-line geographic calculations. The
          optional blue line is bounded OSM road route geometry, with distance
          split between OSM road segments and endpoint connectors. It is not
          travel time, ETA, or turn-by-turn directions. Coordinates are
          independently presented from business verification.
        </footer>
      </div>
    </main>
  );
}
