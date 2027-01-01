export type WorkspaceCatalogSelection = {
  page?: number;
  startPage?: number;
  endPage?: number;
};

export type WorkspaceCatalogPassage = {
  page?: number;
  start: number;
  end: number;
  preview: string;
};

export type WorkspaceCatalogCandidate = {
  fileId: string;
  sourceId: string;
  filename: string;
  mediaType: string;
  modifiedAt: string;
  version: number;
  pageCount?: number;
  score: number;
  duplicate: boolean;
  match: "filename" | "content" | "phrase";
  processState: "queued" | "processing" | "ready" | "unsupported" | "failed";
  unsupportedReason?: string;
  passages: WorkspaceCatalogPassage[];
};

export type WorkspaceCatalogReference = {
  referenceId: string;
  fileId: string;
  sourceId: string;
  accountId: string;
  workspaceId: string;
  version: number;
  selection: WorkspaceCatalogSelection;
  etag: string;
  createdAt?: string;
  expiresAt?: string;
  title?: string;
};

export type WorkspaceCatalogResolution = {
  referenceId: string;
  fileId: string;
  version: number;
  etag: string;
  selection: WorkspaceCatalogSelection;
  mediaType: string;
  filename: string;
  pageCount?: number;
  passages: Array<{
    page?: number;
    text: string;
  }>;
};

export type WorkspaceCatalogSearch = {
  clue?: string;
  content?: string;
  approximateDate?: string;
  page?: number;
  workspaceId: string;
};

export type WorkspaceCatalogSearchResult = {
  candidates: WorkspaceCatalogCandidate[];
  ambiguous: boolean;
  ambiguityReason?: string;
  offline: true;
  searchedAt: string;
};

export type WorkspaceCatalogContract = {
  search: (
    query: WorkspaceCatalogSearch,
  ) => Promise<WorkspaceCatalogSearchResult>;
  attach: (input: {
    workspaceId: string;
    fileId: string;
    expectedVersion: number;
    selection: WorkspaceCatalogSelection;
    idempotencyKey: string;
  }) => Promise<WorkspaceCatalogReference>;
  retrieve: (input: {
    workspaceId: string;
    referenceId: string;
    etag: string;
  }) => Promise<WorkspaceCatalogResolution>;
  revoke: (input: {
    workspaceId: string;
    referenceId: string;
    etag: string;
    idempotencyKey: string;
  }) => Promise<void>;
};

export const workspaceCatalogIdempotencyKey = async (
  operation: "attach" | "revoke",
  parts: readonly (string | number)[],
) => {
  const input = JSON.stringify([operation, ...parts]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `obarito:${operation}:${hash}`;
};

export class WorkspaceCatalogError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: string;

  constructor(status: number, code: string, detail?: string) {
    super(detail ?? code);
    this.name = "WorkspaceCatalogError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const catalogError = async (response: Response) => {
  const body = (await response.json().catch(() => undefined)) as
    | { code?: unknown; detail?: unknown }
    | undefined;
  return new WorkspaceCatalogError(
    response.status,
    typeof body?.code === "string"
      ? body.code
      : "WORKSPACE_CATALOG_UNAVAILABLE",
    typeof body?.detail === "string" ? body.detail : undefined,
  );
};

const readJson = async (response: Response) => {
  if (!response.ok) throw await catalogError(response);
  const body: unknown = await response.json().catch(() => undefined);
  if (!isRecord(body)) {
    throw new WorkspaceCatalogError(
      503,
      "WORKSPACE_CATALOG_RESPONSE_INVALID",
      "The local catalog returned an invalid response.",
    );
  }
  return body;
};

const selectionFrom = (value: unknown): WorkspaceCatalogSelection => {
  if (!isRecord(value)) return {};
  const result: WorkspaceCatalogSelection = {};
  for (const key of ["page", "startPage", "endPage"] as const) {
    if (Number.isInteger(value[key]) && (value[key] as number) >= 1) {
      result[key] = value[key] as number;
    }
  }
  return result;
};

const referenceFrom = (
  value: Record<string, unknown>,
): WorkspaceCatalogReference => {
  if (
    typeof value.referenceId !== "string" ||
    typeof value.fileId !== "string" ||
    typeof value.sourceId !== "string" ||
    typeof value.accountId !== "string" ||
    typeof value.workspaceId !== "string" ||
    !Number.isInteger(value.version) ||
    typeof value.etag !== "string"
  ) {
    throw new WorkspaceCatalogError(
      503,
      "WORKSPACE_CATALOG_RESPONSE_INVALID",
      "The local catalog reference is invalid.",
    );
  }
  return {
    referenceId: value.referenceId,
    fileId: value.fileId,
    sourceId: value.sourceId,
    accountId: value.accountId,
    workspaceId: value.workspaceId,
    version: value.version as number,
    selection: selectionFrom(value.selection ?? value),
    etag: value.etag,
    ...(typeof value.createdAt === "string"
      ? { createdAt: value.createdAt }
      : {}),
    ...(typeof value.expiresAt === "string"
      ? { expiresAt: value.expiresAt }
      : {}),
  };
};

const searchResultFrom = (
  value: Record<string, unknown>,
): WorkspaceCatalogSearchResult => {
  if (
    !Array.isArray(value.candidates) ||
    typeof value.ambiguous !== "boolean" ||
    value.offline !== true ||
    typeof value.searchedAt !== "string"
  ) {
    throw new WorkspaceCatalogError(
      503,
      "WORKSPACE_CATALOG_RESPONSE_INVALID",
      "The local catalog search response is invalid.",
    );
  }
  const candidates: WorkspaceCatalogCandidate[] = value.candidates.map(
    (candidate) => {
      if (
        !isRecord(candidate) ||
        typeof candidate.fileId !== "string" ||
        typeof candidate.sourceId !== "string" ||
        typeof candidate.filename !== "string" ||
        typeof candidate.mediaType !== "string" ||
        typeof candidate.modifiedAt !== "string" ||
        !Number.isInteger(candidate.version) ||
        typeof candidate.score !== "number" ||
        typeof candidate.duplicate !== "boolean" ||
        !["filename", "content", "phrase"].includes(
          candidate.match as string,
        ) ||
        !["queued", "processing", "ready", "unsupported", "failed"].includes(
          candidate.processState as string,
        ) ||
        !Array.isArray(candidate.passages)
      ) {
        throw new WorkspaceCatalogError(
          503,
          "WORKSPACE_CATALOG_RESPONSE_INVALID",
          "A local catalog candidate is invalid.",
        );
      }
      const passages = candidate.passages.map((passage) => {
        if (
          !isRecord(passage) ||
          !Number.isInteger(passage.start) ||
          !Number.isInteger(passage.end) ||
          typeof passage.preview !== "string" ||
          (passage.page !== undefined && !Number.isInteger(passage.page))
        ) {
          throw new WorkspaceCatalogError(
            503,
            "WORKSPACE_CATALOG_RESPONSE_INVALID",
            "A local catalog passage is invalid.",
          );
        }
        return {
          ...(typeof passage.page === "number" ? { page: passage.page } : {}),
          start: passage.start as number,
          end: passage.end as number,
          preview: passage.preview,
        };
      });
      return {
        fileId: candidate.fileId,
        sourceId: candidate.sourceId,
        filename: candidate.filename,
        mediaType: candidate.mediaType,
        modifiedAt: candidate.modifiedAt,
        version: candidate.version as number,
        ...(typeof candidate.pageCount === "number"
          ? { pageCount: candidate.pageCount }
          : {}),
        score: candidate.score,
        duplicate: candidate.duplicate,
        match: candidate.match as WorkspaceCatalogCandidate["match"],
        processState:
          candidate.processState as WorkspaceCatalogCandidate["processState"],
        ...(typeof candidate.unsupportedReason === "string"
          ? { unsupportedReason: candidate.unsupportedReason }
          : {}),
        passages,
      };
    },
  );
  return {
    candidates,
    ambiguous: value.ambiguous,
    ...(typeof value.ambiguityReason === "string"
      ? { ambiguityReason: value.ambiguityReason }
      : {}),
    offline: true,
    searchedAt: value.searchedAt,
  };
};

const resolutionFrom = (
  value: Record<string, unknown>,
): WorkspaceCatalogResolution => {
  if (
    typeof value.referenceId !== "string" ||
    typeof value.fileId !== "string" ||
    !Number.isInteger(value.version) ||
    typeof value.etag !== "string" ||
    typeof value.mediaType !== "string" ||
    typeof value.filename !== "string" ||
    !Array.isArray(value.passages)
  ) {
    throw new WorkspaceCatalogError(
      503,
      "WORKSPACE_CATALOG_RESPONSE_INVALID",
      "The local catalog selection is invalid.",
    );
  }
  const passages = value.passages.map((passage) => {
    if (
      !isRecord(passage) ||
      typeof passage.text !== "string" ||
      (passage.page !== undefined && !Number.isInteger(passage.page))
    ) {
      throw new WorkspaceCatalogError(
        503,
        "WORKSPACE_CATALOG_RESPONSE_INVALID",
        "A resolved catalog passage is invalid.",
      );
    }
    return {
      ...(typeof passage.page === "number" ? { page: passage.page } : {}),
      text: passage.text,
    };
  });
  return {
    referenceId: value.referenceId,
    fileId: value.fileId,
    version: value.version as number,
    etag: value.etag,
    selection: selectionFrom(value.selection),
    mediaType: value.mediaType,
    filename: value.filename,
    ...(typeof value.pageCount === "number"
      ? { pageCount: value.pageCount }
      : {}),
    passages,
  };
};

export const workspaceCatalogContract: WorkspaceCatalogContract = {
  search: async (query) => {
    const response = await fetch("/api/workspace-catalog/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workspaceId: query.workspaceId,
        ...(query.clue ? { clue: query.clue } : {}),
        ...(query.content ? { content: query.content } : {}),
        ...(query.approximateDate ? { date: query.approximateDate } : {}),
      }),
    });
    return searchResultFrom(await readJson(response));
  },
  attach: async (input) => {
    const response = await fetch("/api/workspace-catalog/attachments", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": input.idempotencyKey,
      },
      body: JSON.stringify({
        workspaceId: input.workspaceId,
        fileId: input.fileId,
        expectedVersion: input.expectedVersion,
        selection: input.selection,
      }),
    });
    return referenceFrom(await readJson(response));
  },
  retrieve: async (input) => {
    const params = new URLSearchParams({
      workspaceId: input.workspaceId,
    });
    const response = await fetch(
      `/api/workspace-catalog/attachments/${encodeURIComponent(input.referenceId)}?${params}`,
      { headers: { "if-match": input.etag } },
    );
    return resolutionFrom(await readJson(response));
  },
  revoke: async (input) => {
    const params = new URLSearchParams({
      workspaceId: input.workspaceId,
    });
    const response = await fetch(
      `/api/workspace-catalog/attachments/${encodeURIComponent(input.referenceId)}?${params}`,
      {
        method: "DELETE",
        headers: {
          "if-match": input.etag,
          "idempotency-key": input.idempotencyKey,
        },
      },
    );
    if (!response.ok) throw await catalogError(response);
  },
};
