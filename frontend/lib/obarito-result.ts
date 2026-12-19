export type ObaritoCitation = {
  sourceId: string;
  revisionId: string;
  uri?: string;
  label?: string;
  attribution?: string;
};

export type ObaritoResult = {
  schemaVersion: number;
  kind:
    | "text"
    | "list"
    | "table"
    | "map"
    | "chart"
    | "document"
    | "code"
    | "form"
    | "calendar"
    | "booking"
    | "approval"
    | "payment";
  id: string;
  content: unknown;
  citations?: ObaritoCitation[];
  actions?: Array<Record<string, unknown>>;
  status: string;
};

export type ParsedObaritoResult =
  | { ok: true; prefix: string; result: ObaritoResult }
  | { ok: false; error: "malformed" };

const MARKER = /<!--OBARITO_RESULT:([A-Za-z0-9_-]+)-->/g;
const MAX_MARKER_BYTES = 256 * 1024;

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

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

const validText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 4096;

const validResult = (value: unknown): value is ObaritoResult => {
  if (!object(value)) return false;
  if (
    value.schemaVersion !== 1 ||
    typeof value.kind !== "string" ||
    ![
      "text",
      "list",
      "table",
      "map",
      "chart",
      "document",
      "code",
      "form",
      "calendar",
      "booking",
      "approval",
      "payment",
    ].includes(value.kind) ||
    !validText(value.id) ||
    !["pending", "completed", "failed", "cancelled"].includes(
      typeof value.status === "string" ? value.status : "",
    )
  ) {
    return false;
  }
  if (
    value.kind === "text" ||
    value.kind === "document" ||
    value.kind === "code"
  ) {
    if (
      typeof value.content !== "string" ||
      value.content.length > MAX_MARKER_BYTES
    ) {
      return false;
    }
  }
  if (value.citations !== undefined) {
    if (
      !Array.isArray(value.citations) ||
      value.citations.length > 100 ||
      !value.citations.every(
        (citation) =>
          object(citation) &&
          validText(citation.sourceId) &&
          validText(citation.revisionId),
      )
    ) {
      return false;
    }
  }
  if (value.actions !== undefined) {
    if (
      !Array.isArray(value.actions) ||
      value.actions.length > 20 ||
      !value.actions.every(
        (action) =>
          object(action) &&
          validText(action.capability) &&
          (typeof action.version === "string" ||
            typeof action.version === "number") &&
          typeof action.pendingApproval === "boolean",
      )
    ) {
      return false;
    }
  }
  return true;
};

export function parseObaritoResult(
  content: string,
): ParsedObaritoResult | null {
  const matches = [...content.matchAll(MARKER)];
  if (matches.length === 0) return null;
  if (matches.length !== 1) return { ok: false, error: "malformed" };
  try {
    const match = matches[0];
    const value = JSON.parse(decodeBase64Url(match[1]));
    if (!validResult(value)) return { ok: false, error: "malformed" };
    const result = value;
    const prefix = `${content.slice(0, match.index)}${content.slice(
      (match.index ?? 0) + match[0].length,
    )}`.trim();
    return { ok: true, prefix, result };
  } catch {
    return { ok: false, error: "malformed" };
  }
}

const escapeTableCell = (value: unknown) =>
  String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ");

export function renderObaritoResult(result: ObaritoResult): string {
  let body = "";
  if (result.kind === "text" || result.kind === "document") {
    body = typeof result.content === "string" ? result.content : "";
  } else if (result.kind === "code") {
    body =
      typeof result.content === "string"
        ? `\`\`\`text\n${result.content}\n\`\`\``
        : "";
  } else if (result.kind === "list" && Array.isArray(result.content)) {
    body = result.content
      .map((item) =>
        typeof item === "string" ? `- ${item}` : `- ${escapeTableCell(item)}`,
      )
      .join("\n");
  } else if (
    result.kind === "table" &&
    object(result.content) &&
    Array.isArray(result.content.columns) &&
    Array.isArray(result.content.rows)
  ) {
    const columns = result.content.columns.map(escapeTableCell);
    const rows = result.content.rows.filter(Array.isArray);
    body = [
      `| ${columns.join(" | ")} |`,
      `| ${columns.map(() => "---").join(" | ")} |`,
      ...rows.map((row) => `| ${row.map(escapeTableCell).join(" | ")} |`),
    ].join("\n");
  } else if (result.kind === "chart" && object(result.content)) {
    const data = Array.isArray(result.content.data)
      ? result.content.data
      : Array.isArray(result.content.series)
        ? result.content.series
        : [];
    if (data.length > 0 && data.every(object)) {
      const columns = [
        ...new Set(
          data.flatMap((item) => Object.keys(item as Record<string, unknown>)),
        ),
      ].slice(0, 20);
      body = [
        "### Chart",
        `| ${columns.join(" | ")} |`,
        `| ${columns.map(() => "---").join(" | ")} |`,
        ...data
          .slice(0, 100)
          .map(
            (item) =>
              `| ${columns
                .map((column) =>
                  escapeTableCell((item as Record<string, unknown>)[column]),
                )
                .join(" | ")} |`,
          ),
      ].join("\n");
    } else {
      body = `### Chart\n${JSON.stringify(result.content)}`;
    }
  } else if (result.kind === "form" && object(result.content)) {
    const fields = Array.isArray(result.content.fields)
      ? result.content.fields
      : [];
    body =
      fields
        .filter(object)
        .map(
          (field) =>
            `- ${escapeTableCell(field.label ?? field.name ?? "Field")}: ${
              Array.isArray(field.options)
                ? field.options.map(escapeTableCell).join(", ")
                : "Response required"
            }`,
        )
        .join("\n") || "Selection controls are available.";
  } else if (result.kind === "approval" || result.kind === "payment") {
    body =
      typeof result.content === "string"
        ? result.content
        : "Confirmation required before continuing.";
  } else if (typeof result.content === "string") {
    body = result.content;
  }

  if (result.citations?.length) {
    body += "\n\n**Sources**\n";
    body += result.citations
      .map((citation, index) => {
        const label =
          citation.label ?? citation.attribution ?? `Source ${index + 1}`;
        return citation.uri
          ? `- [${label}](${citation.uri})`
          : `- ${label} (${citation.sourceId}, ${citation.revisionId})`;
      })
      .join("\n");
  }
  return body;
}

export function formatObaritoContent(content: string): string {
  const parsed = parseObaritoResult(content);
  if (!parsed) return content;
  if (!parsed.ok) return content.replace(/<!--OBARITO_RESULT:[^>]*-->/g, "");
  const rendered = renderObaritoResult(parsed.result);
  return [parsed.prefix, rendered].filter(Boolean).join("\n\n");
}
