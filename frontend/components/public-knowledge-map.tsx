"use client";

import {
  readPublicKnowledgeMapPoint,
  type PublicKnowledgeResult,
} from "@/lib/knowledge-client";

export const PublicKnowledgeMap = ({
  items,
}: {
  items: PublicKnowledgeResult[];
}) => {
  const points = items
    .map(readPublicKnowledgeMapPoint)
    .filter((point) => point !== undefined);
  if (!points.length) return null;

  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);
  const latitudeSpan = Math.max(maxLatitude - minLatitude, 0.01);
  const longitudeSpan = Math.max(maxLongitude - minLongitude, 0.01);
  const position = (point: (typeof points)[number]) => ({
    x: 8 + ((point.longitude - minLongitude) / longitudeSpan) * 84,
    y: 92 - ((point.latitude - minLatitude) / latitudeSpan) * 84,
  });

  return (
    <section
      className="rounded-2xl border border-[#ead8dd] bg-white p-4"
      aria-label="Public knowledge map"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">Public map</h2>
        <span className="text-xs text-[#8a6671]">
          {points.length} opted-in location
          {points.length === 1 ? "" : "s"}
        </span>
      </div>
      <svg
        className="mt-3 aspect-[16/9] w-full rounded-xl bg-[#fff9fb]"
        viewBox="0 0 100 100"
        role="img"
        aria-label="Relative map of public knowledge results"
      >
        <path
          d="M 8 8 V 92 H 92"
          fill="none"
          stroke="#ead8dd"
          strokeWidth="1"
        />
        {points.map((point, index) => {
          const { x, y } = position(point);
          return (
            <g key={point.publicationId}>
              <circle cx={x} cy={y} r="2.8" fill="#7d1f3b" />
              <text
                x={x + 3}
                y={y - 2}
                fill="#3d1824"
                fontSize="3.2"
              >
                {index + 1}
              </text>
              <title>
                {point.title}, within {point.radiusMeters} metres
              </title>
            </g>
          );
        })}
      </svg>
      <ol className="mt-3 grid gap-2 text-sm text-[#71545e] sm:grid-cols-2">
        {points.map((point, index) => (
          <li key={point.publicationId} className="flex gap-2">
            <span className="font-semibold text-[#7d1f3b]">{index + 1}.</span>
            <span>
              {point.title} · {point.radiusMeters} m public radius
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-[#8a6671]">
        Locations appear only when a contributor included an explicit public
        map location in the reviewed profile.
      </p>
    </section>
  );
};
