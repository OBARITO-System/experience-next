"use client";

import {
  readPublicKnowledgeComparison,
  readPublicKnowledgeSearch,
  requestPublicKnowledgeComparison,
  sanitizePublicStructuredData,
  type PublicKnowledgeComparison,
  type PublicKnowledgeResult,
} from "@/lib/knowledge-client";
import { publicKnowledgeSearchUrl } from "@/lib/knowledge-gateway";
import { PublicKnowledgeMap } from "@/components/public-knowledge-map";
import { useEffect, useRef, useState } from "react";

const field =
  "rounded-xl border border-[#d9adb9] bg-white px-3 py-2.5 text-sm text-[#3d1824]";
const button =
  "rounded-xl border border-[#a84c69] bg-[#7d1f3b] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";

const currentSearch = () => {
  const params = new URLSearchParams(window.location.search);
  return {
    q: params.get("q") ?? "",
    language:
      params.get("language") ?? navigator.language?.slice(0, 35) ?? "en",
    kind: params.get("kind") ?? "",
    serviceType: params.get("serviceType") ?? "",
    areaServed: params.get("areaServed") ?? "",
    lat: params.get("lat") ?? "",
    lon: params.get("lon") ?? "",
    radiusKm: params.get("radiusKm") ?? "",
    cursor: params.get("cursor") ?? undefined,
    selected: params.get("selected"),
  };
};

const boundedNumber = (value: string) => {
  if (!value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

const resultHref = (
  item: PublicKnowledgeResult,
  values: ReturnType<typeof currentSearch>,
) => {
  const params = new URLSearchParams(window.location.search);
  params.set("q", values.q);
  params.set("selected", item.publicationId);
  return `/search?${params.toString()}`;
};

const ResultCard = ({
  item,
  selected,
  compared,
  onCompare,
  href,
}: {
  item: PublicKnowledgeResult;
  selected: boolean;
  compared: boolean;
  onCompare: () => void;
  href: string;
}) => {
  const structured = sanitizePublicStructuredData(item.structuredData);
  const verification =
    typeof item.verification.status === "string"
      ? item.verification.status
      : "unverified";
  const serviceType =
    structured && typeof structured === "object" && "serviceType" in structured
      ? String(structured.serviceType)
      : "";
  return (
    <article
      className="rounded-2xl border border-[#ead8dd] bg-white p-4 shadow-sm"
      data-selected={selected ? "true" : undefined}
      id={item.publicationId}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={compared}
          onChange={onCompare}
          aria-label={`Compare ${item.title}`}
          className="mt-1"
        />
        <div className="min-w-0 flex-1">
          <a
            href={href}
            className="text-lg font-semibold text-[#7d1f3b] underline-offset-4 hover:underline"
          >
            {item.title}
          </a>
          <p className="mt-2 text-sm leading-6 text-[#5c3d47]">
            {item.snippet}
          </p>
          <p className="mt-2 text-xs text-[#8a6671]">
            Score {item.score.toFixed(4)} · Publication{" "}
            <code>{item.publicationId}</code>
          </p>
          <p className="mt-1 text-xs font-medium text-[#71545e]">
            Verification: {verification}
            {serviceType ? ` · Service: ${serviceType}` : ""}
            {` · ${item.citation.references.length} public source${
              item.citation.references.length === 1 ? "" : "s"
            }`}
          </p>
        </div>
      </div>
      <details className="mt-3 text-sm text-[#5c3d47]" open={selected}>
        <summary className="cursor-pointer font-medium">
          Inspect source and public structured data
        </summary>
        <div className="mt-3 space-y-3">
          <p>
            Revision <code>{item.citation.revisionId}</code>; source{" "}
            <code>{item.citation.sourceId}</code>
          </p>
          {item.citation.references.length > 0 ? (
            <ul className="space-y-2">
              {item.citation.references.map((reference) => (
                <li key={reference.id}>
                  {reference.url ? (
                    <a
                      className="font-medium text-[#7d1f3b] underline"
                      href={reference.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {reference.title}
                    </a>
                  ) : (
                    <span className="font-medium">{reference.title}</span>
                  )}
                  <p>{reference.snippet}</p>
                  <p className="text-xs text-[#8a6671]">
                    {reference.provenance.language} ·{" "}
                    {reference.provenance.licenseRef}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p>No source reference was returned.</p>
          )}
          <pre className="overflow-x-auto rounded-xl bg-[#fff9fb] p-3 text-xs whitespace-pre-wrap">
            {JSON.stringify(structured, null, 2)}
          </pre>
        </div>
      </details>
    </article>
  );
};

export const PublicKnowledgeSearchPage = () => {
  const [values, setValues] = useState({
    q: "",
    language: "en",
    kind: "",
    serviceType: "",
    areaServed: "",
    lat: "",
    lon: "",
    radiusKm: "",
    cursor: undefined as string | undefined,
    selected: null as string | null,
  });
  const [results, setResults] = useState<PublicKnowledgeResult[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [comparison, setComparison] = useState<
    PublicKnowledgeComparison | undefined
  >();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | undefined>(undefined);

  const runSearch = async (cursor?: string) => {
    if (!values.q.trim()) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setLoading(true);
    setError("");
    setComparison(undefined);
    try {
      const response = await fetch(
        publicKnowledgeSearchUrl(values.q, values.language, {
          cursor,
          kind: values.kind,
          serviceType: values.serviceType,
          areaServed: values.areaServed,
          lat: boundedNumber(values.lat),
          lon: boundedNumber(values.lon),
          radiusKm: boundedNumber(values.radiusKm),
        }),
        { signal: controller.signal },
      );
      const body = await response.json();
      const search = response.ok ? readPublicKnowledgeSearch(body) : undefined;
      if (!search) {
        setError(
          typeof body?.code === "string"
            ? body.code
            : `Search failed (${response.status})`,
        );
        return;
      }
      setResults(search.items);
      setNextCursor(search.nextCursor);
      const params = new URLSearchParams();
      params.set("q", values.q.trim());
      params.set("language", values.language);
      if (values.kind) params.set("kind", values.kind);
      if (values.serviceType) params.set("serviceType", values.serviceType);
      if (values.areaServed) params.set("areaServed", values.areaServed);
      if (values.lat.trim()) params.set("lat", values.lat.trim());
      if (values.lon.trim()) params.set("lon", values.lon.trim());
      if (values.radiusKm.trim())
        params.set("radiusKm", values.radiusKm.trim());
      if (cursor) params.set("cursor", cursor);
      if (values.selected) params.set("selected", values.selected);
      window.history.replaceState(null, "", `/search?${params.toString()}`);
    } catch {
      if (!controller.signal.aborted) {
        setError("Public Knowledge search is unavailable.");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!active) return;
      const initial = currentSearch();
      setValues(initial);
      if (!initial.q) return;
      abort.current = controller;
      setLoading(true);
      void fetch(
        publicKnowledgeSearchUrl(initial.q, initial.language, {
          cursor: initial.cursor,
          kind: initial.kind,
          serviceType: initial.serviceType,
          areaServed: initial.areaServed,
          lat: boundedNumber(initial.lat),
          lon: boundedNumber(initial.lon),
          radiusKm: boundedNumber(initial.radiusKm),
        }),
        { signal: controller.signal },
      )
        .then(async (response) => {
          const body = await response.json();
          const search = response.ok
            ? readPublicKnowledgeSearch(body)
            : undefined;
          if (!search) {
            setError("Public Knowledge search is unavailable.");
            return;
          }
          setResults(search.items);
          setNextCursor(search.nextCursor);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setError("Public Knowledge search is unavailable.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const toggleComparison = (entityId: string) => {
    setComparisonIds((current) =>
      current.includes(entityId)
        ? current.filter((id) => id !== entityId)
        : current.length < 10
          ? [...current, entityId]
          : current,
    );
  };

  const compare = async () => {
    if (comparisonIds.length < 2) return;
    setLoading(true);
    setError("");
    try {
      const response = await requestPublicKnowledgeComparison(
        comparisonIds,
        comparisonIds[0],
        values.language,
      );
      const body = await response.json();
      const parsed = response.ok
        ? readPublicKnowledgeComparison(body)
        : undefined;
      if (!parsed) {
        setError("Knowledge comparison is unavailable.");
      } else {
        setComparison(parsed);
      }
    } catch {
      setError("Knowledge comparison is unavailable.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-dvh bg-[#fff9fb] px-4 py-6 text-[#3d1824] sm:px-7">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-center justify-between gap-4">
          <a
            href="/"
            className="text-sm font-semibold tracking-[0.12em] text-[#5c1a2d]"
          >
            OBARITO
          </a>
          <h1 className="text-xl font-semibold">Structured Search</h1>
          <a className="text-sm text-[#7d1f3b] underline" href="/">
            Conversation
          </a>
        </header>
        <form
          className="grid gap-3 rounded-2xl border border-[#ead8dd] bg-white p-4 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            setValues((current) => ({
              ...current,
              cursor: undefined,
              selected: null,
            }));
            void runSearch();
          }}
        >
          <label className="grid gap-1 md:col-span-2">
            <span className="text-sm font-medium">Describe the need</span>
            <input
              className={field}
              value={values.q}
              onChange={(event) =>
                setValues((current) => ({ ...current, q: event.target.value }))
              }
              placeholder="A pump has stopped working in Laksam"
              maxLength={500}
              required
            />
          </label>
          {[
            ["kind", "Entity kind"],
            ["serviceType", "Service type"],
            ["areaServed", "Area served"],
          ].map(([key, label]) => (
            <label className="grid gap-1" key={key}>
              <span className="text-sm font-medium">{label}</span>
              <input
                className={field}
                value={values[key as "kind" | "serviceType" | "areaServed"]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [key]: event.target.value,
                  }))
                }
              />
            </label>
          ))}
          <label className="grid gap-1">
            <span className="text-sm font-medium">Language</span>
            <input
              className={field}
              value={values.language}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  language: event.target.value,
                }))
              }
              maxLength={35}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-sm font-medium">Latitude</span>
            <input
              type="number"
              min={-90}
              max={90}
              step="any"
              className={field}
              value={values.lat}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  lat: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1">
            <span className="text-sm font-medium">Longitude</span>
            <input
              type="number"
              min={-180}
              max={180}
              step="any"
              className={field}
              value={values.lon}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  lon: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1">
            <span className="text-sm font-medium">Radius (km)</span>
            <input
              type="number"
              min={0}
              max={2000}
              step="any"
              className={field}
              value={values.radiusKm}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  radiusKm: event.target.value,
                }))
              }
            />
          </label>
          <div className="flex items-end">
            <button className={button} type="submit" disabled={loading}>
              {loading ? "Searching…" : "Search"}
            </button>
          </div>
        </form>
        {error && (
          <p
            className="rounded-xl bg-[#fff0f3] p-3 text-sm text-[#8b163b]"
            role="alert"
          >
            {error}
          </p>
        )}
        <section aria-live="polite" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-[#71545e]">{results.length} results</p>
            <button
              className={button}
              type="button"
              disabled={comparisonIds.length < 2 || loading}
              onClick={() => void compare()}
            >
              Compare selected
            </button>
          </div>
          <PublicKnowledgeMap items={results} />
          {results.map((item) => (
            <ResultCard
              key={item.publicationId}
              item={item}
              selected={values.selected === item.publicationId}
              compared={comparisonIds.includes(item.selection.entityId)}
              onCompare={() => toggleComparison(item.selection.entityId)}
              href={resultHref(item, values)}
            />
          ))}
          {nextCursor && (
            <button
              className={button}
              type="button"
              disabled={loading}
              onClick={() => {
                setValues((current) => ({ ...current, cursor: nextCursor }));
                void runSearch(nextCursor);
              }}
            >
              Next results
            </button>
          )}
        </section>
        {comparison && (
          <section className="rounded-2xl border border-[#ead8dd] bg-white p-4">
            <h2 className="text-lg font-semibold">Comparison</h2>
            <pre className="mt-3 overflow-x-auto text-xs whitespace-pre-wrap">
              {JSON.stringify(comparison, null, 2)}
            </pre>
          </section>
        )}
      </div>
    </main>
  );
};
