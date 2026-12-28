export type ObaritoCitation = {
  sourceId: string;
  revisionId: string;
  uri?: string;
  label?: string;
  attribution?: string;
};

export type ObaritoActionDescriptor = {
  capability: string;
  version: string | number;
  pendingApproval: boolean;
  label?: string;
  metadata?: Record<string, unknown>;
};

type ObaritoResultBase = {
  schemaVersion: 1;
  id: string;
  citations?: ObaritoCitation[];
  actions?: ObaritoActionDescriptor[];
  status: "pending" | "completed" | "failed" | "cancelled";
};

export type ObaritoResult =
  | (ObaritoResultBase & { kind: "text"; content: string })
  | (ObaritoResultBase & { kind: "list"; content: string[] })
  | (ObaritoResultBase & {
      kind: "table";
      content: { columns: string[]; rows: string[][] };
    })
  | (ObaritoResultBase & { kind: "document"; content: string })
  | (ObaritoResultBase & { kind: "approval"; content: string });

export type ParsedObaritoResult =
  | { ok: true; prefix: string; result: ObaritoResult }
  | { ok: false; error: "malformed" };

export type ObaritoMessagePart =
  | { type: "text"; text: string }
  | { type: "data"; name: "obarito-result"; data: ObaritoResult };

const MARKER = /<!--OBARITO_RESULT:([A-Za-z0-9_-]+)-->/g;
const ANY_MARKER = /<!--OBARITO_RESULT:[\s\S]*?-->/g;
const MAX_MARKER_BYTES = 256 * 1024;
const RESULT_KEYS = [
  "schemaVersion",
  "kind",
  "id",
  "content",
  "citations",
  "actions",
  "status",
];
const CITATION_KEYS = ["sourceId", "revisionId", "uri", "label", "attribution"];
const ACTION_KEYS = [
  "capability",
  "version",
  "pendingApproval",
  "label",
  "metadata",
];

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasOnlyKeys = (
  value: Record<string, unknown>,
  allowed: readonly string[],
) => Object.keys(value).every((key) => allowed.includes(key));

const validText = (value: unknown, maxLength = 4096): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= maxLength;

const safeCitationUri = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
};

const validCitation = (value: unknown): value is ObaritoCitation => {
  if (
    !object(value) ||
    !hasOnlyKeys(value, CITATION_KEYS) ||
    !validText(value.sourceId) ||
    !validText(value.revisionId)
  ) {
    return false;
  }
  return (
    (value.uri === undefined || safeCitationUri(value.uri)) &&
    (value.label === undefined || validText(value.label)) &&
    (value.attribution === undefined || validText(value.attribution))
  );
};

const validAction = (value: unknown): value is ObaritoActionDescriptor => {
  if (
    !object(value) ||
    !hasOnlyKeys(value, ACTION_KEYS) ||
    !validText(value.capability) ||
    typeof value.pendingApproval !== "boolean" ||
    (!validText(value.version, 64) &&
      !(typeof value.version === "number" && Number.isFinite(value.version)))
  ) {
    return false;
  }
  if (value.label !== undefined && !validText(value.label)) return false;
  if (value.metadata === undefined) return true;
  if (!object(value.metadata)) return false;
  const state = value.metadata.state;
  if (
    state !== undefined &&
    !["pending", "rejected", "completed"].includes(
      typeof state === "string" ? state : "",
    )
  ) {
    return false;
  }
  try {
    return (
      new TextEncoder().encode(JSON.stringify(value.metadata)).length <= 16_384
    );
  } catch {
    return false;
  }
};

const validStringList = (value: unknown, maxItems = 100): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= maxItems &&
  value.every((item) => validText(item));

const validTable = (
  value: unknown,
): value is { columns: string[]; rows: string[][] } => {
  if (!object(value) || !hasOnlyKeys(value, ["columns", "rows"])) {
    return false;
  }
  const columns = value.columns;
  const rows = value.rows;
  if (
    !validStringList(columns, 20) ||
    !Array.isArray(rows) ||
    rows.length > 100
  ) {
    return false;
  }
  return rows.every(
    (row) =>
      Array.isArray(row) &&
      row.length === columns.length &&
      row.every((cell) => typeof cell === "string" && cell.length <= 4096),
  );
};

export const isObaritoResult = (value: unknown): value is ObaritoResult => {
  if (
    !object(value) ||
    !hasOnlyKeys(value, RESULT_KEYS) ||
    value.schemaVersion !== 1 ||
    !validText(value.id) ||
    !["pending", "completed", "failed", "cancelled"].includes(
      typeof value.status === "string" ? value.status : "",
    )
  ) {
    return false;
  }
  if (
    value.citations !== undefined &&
    (!Array.isArray(value.citations) ||
      value.citations.length > 100 ||
      !value.citations.every(validCitation))
  ) {
    return false;
  }
  if (
    value.actions !== undefined &&
    (!Array.isArray(value.actions) ||
      value.actions.length > 20 ||
      !value.actions.every(validAction))
  ) {
    return false;
  }

  switch (value.kind) {
    case "text":
    case "document":
    case "approval":
      return (
        typeof value.content === "string" &&
        value.content.length <= MAX_MARKER_BYTES
      );
    case "list":
      return validStringList(value.content);
    case "table":
      return validTable(value.content);
    default:
      return false;
  }
};

const decodeBase64Url = (value: string) => {
  if (value.length > Math.ceil((MAX_MARKER_BYTES * 4) / 3)) {
    throw new Error("large result");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

export function parseObaritoResult(
  content: string,
): ParsedObaritoResult | null {
  const markerMatches = [...content.matchAll(ANY_MARKER)];
  const matches = [...content.matchAll(MARKER)];
  if (markerMatches.length === 0) return null;
  if (matches.length !== 1 || markerMatches.length !== 1) {
    return { ok: false, error: "malformed" };
  }
  try {
    const match = matches[0];
    const value: unknown = JSON.parse(decodeBase64Url(match[1]));
    if (!isObaritoResult(value)) return { ok: false, error: "malformed" };
    const prefix = `${content.slice(0, match.index)}${content.slice(
      (match.index ?? 0) + match[0].length,
    )}`.trim();
    return { ok: true, prefix, result: value };
  } catch {
    return { ok: false, error: "malformed" };
  }
}

const escapeMarkdown = (value: string) =>
  value.replace(/([\\`*_[\]<>#|])/g, "\\$1").replace(/\r?\n/g, " ");

const escapeTableCell = (value: string) =>
  escapeMarkdown(value).replace(/\r?\n/g, " ");

export function renderObaritoResult(result: ObaritoResult): string {
  let body = "";
  switch (result.kind) {
    case "text":
    case "document":
    case "approval":
      body = escapeMarkdown(result.content);
      break;
    case "list":
      body = result.content
        .map((item) => `- ${escapeMarkdown(item)}`)
        .join("\n");
      break;
    case "table":
      body = [
        `| ${result.content.columns.map(escapeTableCell).join(" | ")} |`,
        `| ${result.content.columns.map(() => "---").join(" | ")} |`,
        ...result.content.rows.map(
          (row) => `| ${row.map(escapeTableCell).join(" | ")} |`,
        ),
      ].join("\n");
      break;
  }

  if (result.actions?.length) {
    body += `${body ? "\n\n" : ""}**Actions**\n`;
    body += result.actions
      .map(
        (action) =>
          `- ${escapeMarkdown(action.label ?? action.capability)} (${action.pendingApproval ? "pending approval" : "unavailable"})`,
      )
      .join("\n");
  }
  if (result.citations?.length) {
    body += `${body ? "\n\n" : ""}**Sources**\n`;
    body += result.citations
      .map((citation, index) => {
        const label = escapeMarkdown(
          citation.label ?? citation.attribution ?? `Source ${index + 1}`,
        );
        if (!citation.uri) {
          return `- ${label} (${escapeMarkdown(citation.sourceId)}, ${escapeMarkdown(citation.revisionId)})`;
        }
        return `- [${label}](<${new URL(citation.uri).href}>)`;
      })
      .join("\n");
  }
  return body;
}

export function formatObaritoContent(content: string): string {
  const parsed = parseObaritoResult(content);
  if (!parsed) {
    const withoutMarkers = content.replace(ANY_MARKER, "");
    return withoutMarkers === content ? content : withoutMarkers.trim();
  }
  if (!parsed.ok) return content.replace(ANY_MARKER, "").trim();
  const rendered = renderObaritoResult(parsed.result);
  return [parsed.prefix, rendered].filter(Boolean).join("\n\n");
}

export function formatObaritoMessageParts(
  content: string,
): ObaritoMessagePart[] {
  const parsed = parseObaritoResult(content);
  if (!parsed) {
    const markerStart = content.indexOf("<!--OBARITO_RESULT:");
    const visible = (
      markerStart === -1 ? content : content.slice(0, markerStart)
    )
      .replace(ANY_MARKER, "")
      .trimEnd();
    return visible ? [{ type: "text", text: visible }] : [];
  }
  const parts: ObaritoMessagePart[] = [];
  if (parsed.ok) {
    if (parsed.prefix) parts.push({ type: "text", text: parsed.prefix });
    parts.push({
      type: "data",
      name: "obarito-result",
      data: parsed.result,
    });
    return parts;
  }
  const visible = content.replace(ANY_MARKER, "").trimEnd();
  return visible ? [{ type: "text", text: visible }] : [];
}
