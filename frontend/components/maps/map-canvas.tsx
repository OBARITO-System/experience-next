"use client";

import "leaflet/dist/leaflet.css";

import type {
  LatLngExpression,
  LayerGroup,
  Map as LeafletMap,
  Marker,
} from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  clusterFitCoordinates,
  clusterMapRecords,
  selectedClusterId,
  wrapLongitude,
} from "@/lib/maps/geometry";
import type {
  GeoBoundingBox,
  GeoCoordinate,
  GeoPlace,
  MapSearchRecord,
  RouteGeometry,
} from "@/lib/maps/model";

type LeafletModule = typeof import("leaflet");

type MapView = {
  center: GeoCoordinate;
  zoom: number;
};

type MapCanvasProps = {
  records: readonly MapSearchRecord[];
  selectedId: string | null;
  focusedPlace: GeoPlace | null;
  route: RouteGeometry | null;
  view: MapView;
  fitToResults: boolean;
  onSelect: (id: string) => void;
  onViewChange: (view: MapView, bounds: GeoBoundingBox) => void;
};

const leafletCoordinate = (coordinate: GeoCoordinate): LatLngExpression => [
  coordinate.latitude,
  coordinate.longitude,
];

const toBoundingBox = (map: LeafletMap): GeoBoundingBox => {
  const bounds = map.getBounds();
  return {
    north: bounds.getNorth(),
    south: bounds.getSouth(),
    east: wrapLongitude(bounds.getEast()),
    west: wrapLongitude(bounds.getWest()),
  };
};

export function MapCanvas({
  records,
  selectedId,
  focusedPlace,
  route,
  view,
  fitToResults,
  onSelect,
  onViewChange,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<LeafletModule | null>(null);
  const markersRef = useRef<LayerGroup | null>(null);
  const markerIndexRef = useRef(new Map<string, Marker>());
  const [ready, setReady] = useState(false);
  const [renderError, setRenderError] = useState("");
  const [zoom, setZoom] = useState(view.zoom);
  const onSelectRef = useRef(onSelect);
  const onViewChangeRef = useRef(onViewChange);
  onSelectRef.current = onSelect;
  onViewChangeRef.current = onViewChange;
  const initialViewRef = useRef(view);
  const recordSignature = useMemo(
    () =>
      records
        .map(
          (record) =>
            `${record.id}:${record.revisionId}:${record.location.coordinate?.latitude ?? ""}:${record.location.coordinate?.longitude ?? ""}`,
        )
        .join(";"),
    [records],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: LeafletMap | null = null;
    let observer: ResizeObserver | undefined;
    const markerIndex = markerIndexRef.current;
    setReady(false);
    setRenderError("");

    void import("leaflet")
      .then((leaflet) => {
        if (cancelled) return;
        leafletRef.current = leaflet;
        map = leaflet.map(container, {
          keyboard: true,
          zoomControl: true,
          attributionControl: true,
        });
        mapRef.current = map;
        map.attributionControl.setPrefix(false);
        map.attributionControl.addAttribution(
          "Interactive coordinate view · Leaflet",
        );
        leaflet.control.scale({ imperial: false, maxWidth: 110 }).addTo(map);
        map.getContainer().tabIndex = 0;
        map.setView(
          leafletCoordinate(initialViewRef.current.center),
          initialViewRef.current.zoom,
        );
        const handleMove = () => {
          if (!map) return;
          const center = map.getCenter();
          const nextZoom = map.getZoom();
          setZoom(nextZoom);
          onViewChangeRef.current(
            {
              center: { latitude: center.lat, longitude: center.lng },
              zoom: nextZoom,
            },
            toBoundingBox(map),
          );
        };
        map.on("moveend", handleMove);
        observer = new ResizeObserver(() => map?.invalidateSize());
        observer.observe(container);
        handleMove();
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setRenderError("The interactive map could not load.");
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (map) {
        (map as LeafletMap & { _animatingZoom: boolean })._animatingZoom =
          false;
        map.remove();
      }
      mapRef.current = null;
      markersRef.current = null;
      markerIndex.clear();
    };
  }, []);

  useEffect(() => {
    const leaflet = leafletRef.current;
    const map = mapRef.current;
    if (!leaflet || !map || !ready) return;
    markersRef.current?.remove();
    markerIndexRef.current.clear();
    const layer = leaflet.layerGroup().addTo(map);
    markersRef.current = layer;
    const clusters = clusterMapRecords(records, zoom);
    const activeClusterId = selectedClusterId(clusters, selectedId);
    for (const record of records) {
      if (!record.location.coordinate || !record.location.radiusMeters) {
        continue;
      }
      leaflet
        .circle(leafletCoordinate(record.location.coordinate), {
          radius: record.location.radiusMeters,
          color: record.id === selectedId ? "#b65b24" : "#35785c",
          fillColor: record.id === selectedId ? "#b65b24" : "#6ba88c",
          fillOpacity: record.id === selectedId ? 0.15 : 0.08,
          interactive: false,
          opacity: 0.55,
          weight: 1,
        })
        .addTo(layer);
    }
    for (const cluster of clusters) {
      const count = cluster.records.length;
      const selected = cluster.id === activeClusterId;
      const marker = leaflet
        .marker(leafletCoordinate(cluster.coordinate), {
          keyboard: count === 1,
          title:
            count === 1
              ? cluster.records[0]?.title
              : `${count} public locations`,
          icon: leaflet.divIcon({
            className: "obarito-map-marker-shell",
            html: count === 1 ? "" : `<span>${count}</span>`,
            iconAnchor: [16, 16],
            iconSize: [32, 32],
          }),
        })
        .addTo(layer)
        .on("click", () => {
          if (count === 1) {
            const record = cluster.records[0];
            if (record) onSelectRef.current(record.id);
            return;
          }
          map.setView(
            leafletCoordinate(cluster.coordinate),
            Math.min(map.getZoom() + 2, 18),
          );
        });
      marker
        .getElement()
        ?.setAttribute("data-selected", selected ? "true" : "false");
      for (const record of cluster.records) {
        markerIndexRef.current.set(record.id, marker);
      }
    }

    if (focusedPlace?.coordinate && focusedPlace.coverageRadiusMeters) {
      leaflet
        .circle(leafletCoordinate(focusedPlace.coordinate), {
          radius: focusedPlace.coverageRadiusMeters,
          color: "#6d5a17",
          fillColor: "#d8bd67",
          fillOpacity: 0.07,
          interactive: false,
          opacity: 0.5,
          weight: 1,
          dashArray: "5 5",
        })
        .addTo(layer);
    }
    if (route) {
      leaflet
        .polyline(route.points.map(leafletCoordinate), {
          color: "#315f8c",
          opacity: 0.85,
          weight: 4,
        })
        .addTo(layer);
    }

    if (fitToResults && clusters.length) {
      const coordinates =
        clusterFitCoordinates(clusters).map(leafletCoordinate);
      if (coordinates.length === 1) {
        map.setView(coordinates[0]!, 13);
      } else if (coordinates.length > 1) {
        map.fitBounds(leaflet.latLngBounds(coordinates), {
          padding: [36, 36],
          maxZoom: 13,
        });
      }
    }
    return () => {
      layer.remove();
      if (markersRef.current === layer) markersRef.current = null;
    };
  }, [
    fitToResults,
    focusedPlace,
    ready,
    recordSignature,
    records,
    route,
    selectedId,
    zoom,
  ]);

  useEffect(() => {
    if (!ready) return;
    for (const marker of new Set(markerIndexRef.current.values())) {
      marker.getElement()?.setAttribute("data-selected", "false");
    }
    if (selectedId) {
      markerIndexRef.current
        .get(selectedId)
        ?.getElement()
        ?.setAttribute("data-selected", "true");
    }
    const record = records.find((candidate) => candidate.id === selectedId);
    if (record?.location.coordinate) {
      mapRef.current?.panTo(leafletCoordinate(record.location.coordinate), {
        animate: false,
      });
    }
  }, [ready, records, selectedId]);

  useEffect(() => {
    if (ready && focusedPlace?.coordinate) {
      mapRef.current?.panTo(leafletCoordinate(focusedPlace.coordinate), {
        animate: false,
      });
    }
  }, [focusedPlace, ready]);

  const resetCenter = () => {
    const home = initialViewRef.current;
    const map = mapRef.current;
    if (!map) return;
    map.setView(leafletCoordinate(home.center), home.zoom);
    onViewChangeRef.current(home, toBoundingBox(map));
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#d6e0d8] bg-[#eef5ef]">
      <div
        ref={containerRef}
        className="obarito-coordinate-map h-[360px] w-full sm:h-[460px] xl:h-[580px]"
        role="region"
        aria-label={`Interactive map showing ${records.filter((record) => record.location.coordinate).length} public locations`}
        aria-busy={!ready && !renderError}
        data-zoom={zoom}
      />
      {!ready && !renderError ? (
        <div
          className="absolute inset-0 flex items-center justify-center bg-[#f4f8f4] text-sm text-[#526158]"
          role="status"
        >
          Loading interactive map
        </div>
      ) : null}
      {renderError ? (
        <div
          className="absolute inset-0 flex items-center justify-center bg-[#f4f8f4] p-6 text-center text-sm text-[#8d233c]"
          role="alert"
        >
          {renderError} The accessible results list remains available.
        </div>
      ) : null}
      <button
        type="button"
        onClick={resetCenter}
        className="absolute top-3 right-3 z-[500] rounded-lg border border-[#bac9be] bg-white/95 px-3 py-2 text-xs font-semibold text-[#173b2b] shadow-sm hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176b4b]"
      >
        Restore center
      </button>
      <div className="pointer-events-none absolute right-3 bottom-5 z-[500] rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-[#526158] shadow-sm">
        Public coordinates only · no route tiles
      </div>
    </div>
  );
}
