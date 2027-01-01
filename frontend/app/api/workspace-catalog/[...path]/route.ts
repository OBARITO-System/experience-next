import { NextRequest, NextResponse } from "next/server";
import {
  authenticatedCatalogScope,
  readWorkspaceCatalogConnection,
  requestWorkspaceCatalogHost,
  WorkspaceCatalogHostError,
} from "../../../../lib/workspace-catalog-host";

export const runtime = "nodejs";

const idPattern = /^[A-Za-z0-9._:-]{1,200}$/;

const publicError = (error: unknown) => {
  if (error instanceof WorkspaceCatalogHostError) {
    return NextResponse.json(
      { code: error.code, detail: error.message },
      { status: error.status },
    );
  }
  return NextResponse.json(
    {
      code: "WORKSPACE_CATALOG_UNAVAILABLE",
      detail: "The local catalog request failed.",
    },
    { status: 503 },
  );
};

const record = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const selection = (body: Record<string, unknown>) => {
  const page = body.page;
  const startPage = body.startPage;
  const endPage = body.endPage;
  return {
    ...(typeof page === "number" ? { page } : {}),
    ...(typeof startPage === "number" ? { startPage } : {}),
    ...(typeof endPage === "number" ? { endPage } : {}),
  };
};

const searchResponse = (body: Record<string, unknown>) => {
  const candidates = Array.isArray(body.candidates)
    ? body.candidates.flatMap((candidate) => {
        const value = record(candidate);
        if (!value) return [];
        const passages = Array.isArray(value.passages)
          ? value.passages.flatMap((passage) => {
              const item = record(passage);
              if (!item) return [];
              return [
                {
                  ...(typeof item.page === "number" ? { page: item.page } : {}),
                  start: item.start,
                  end: item.end,
                  preview: item.preview,
                },
              ];
            })
          : [];
        return [
          {
            fileId: value.fileId,
            sourceId: value.sourceId,
            filename: value.filename,
            mediaType: value.mediaType,
            modifiedAt: value.modifiedAt,
            version: value.version,
            ...(typeof value.pageCount === "number"
              ? { pageCount: value.pageCount }
              : {}),
            score: value.score,
            duplicate: value.duplicate,
            match: value.match,
            processState: value.processState,
            ...(typeof value.unsupportedReason === "string"
              ? { unsupportedReason: value.unsupportedReason }
              : {}),
            passages,
          },
        ];
      })
    : [];
  return {
    candidates,
    ambiguous: body.ambiguous === true,
    ...(typeof body.ambiguityReason === "string"
      ? { ambiguityReason: body.ambiguityReason }
      : {}),
    offline: true,
    searchedAt:
      typeof body.searchedAt === "string"
        ? body.searchedAt
        : new Date().toISOString(),
  };
};

const referenceResponse = (body: Record<string, unknown>) => ({
  referenceId: body.referenceId,
  fileId: body.fileId,
  sourceId: body.sourceId,
  accountId: body.accountId,
  workspaceId: body.workspaceId,
  version: body.version,
  selection: selection(body),
  etag: body.etag,
  ...(typeof body.createdAt === "string" ? { createdAt: body.createdAt } : {}),
  ...(typeof body.expiresAt === "string" ? { expiresAt: body.expiresAt } : {}),
});

const resolutionResponse = (body: Record<string, unknown>) => ({
  referenceId: body.referenceId,
  fileId: body.fileId,
  version: body.version,
  etag: body.etag,
  selection: record(body.selection) ? selection(record(body.selection)!) : {},
  mediaType: body.mediaType,
  filename: body.filename,
  ...(typeof body.pageCount === "number" ? { pageCount: body.pageCount } : {}),
  passages: Array.isArray(body.passages)
    ? body.passages.flatMap((passage) => {
        const value = record(passage);
        if (!value) return [];
        return [
          {
            ...(typeof value.page === "number" ? { page: value.page } : {}),
            text: value.text,
          },
        ];
      })
    : [],
});

const upstreamResponse = async (
  upstream: Response,
  kind: "search" | "reference" | "resolution",
) => {
  if (upstream.status === 204) {
    return new NextResponse(null, { status: 204 });
  }
  const body = record(
    (await upstream.json().catch(() => undefined)) as unknown,
  );
  if (!upstream.ok) {
    const error = record(body?.error);
    return NextResponse.json(
      {
        code:
          typeof error?.code === "string"
            ? error.code
            : "WORKSPACE_CATALOG_HOST_ERROR",
        ...(typeof error?.detail === "string" ? { detail: error.detail } : {}),
      },
      { status: upstream.status },
    );
  }
  if (!body) {
    return NextResponse.json(
      {
        code: "WORKSPACE_CATALOG_RESPONSE_INVALID",
        detail: "The local catalog returned an invalid response.",
      },
      { status: 503 },
    );
  }
  const sanitized =
    kind === "search"
      ? searchResponse(body)
      : kind === "reference"
        ? referenceResponse(body)
        : resolutionResponse(body);
  return NextResponse.json(sanitized, {
    status: upstream.status,
    headers: upstream.headers.get("etag")
      ? { etag: upstream.headers.get("etag")! }
      : {},
  });
};

const workspaceIdFrom = (
  request: NextRequest,
  body?: Record<string, unknown>,
) =>
  typeof body?.workspaceId === "string"
    ? body.workspaceId
    : request.nextUrl.searchParams.get("workspaceId");

const requireWorkspace = (
  request: NextRequest,
  expectedWorkspaceId: string,
  body?: Record<string, unknown>,
) => {
  const workspaceId = workspaceIdFrom(request, body);
  if (!workspaceId || workspaceId !== expectedWorkspaceId) {
    throw new WorkspaceCatalogHostError(
      403,
      "WORKSPACE_CATALOG_SCOPE_MISMATCH",
      "The requested workspace does not match the issued catalog scope.",
    );
  }
};

const normalizedSearchBody = (body: Record<string, unknown>) => {
  const queryParts = [body.clue, body.content].filter(
    (value): value is string =>
      typeof value === "string" && value.trim().length > 0,
  );
  if (queryParts.length === 0) {
    throw new WorkspaceCatalogHostError(
      422,
      "WORKSPACE_CATALOG_QUERY_REQUIRED",
      "Provide an approximate clue or content phrase.",
    );
  }
  const query = queryParts.join(" ").trim();
  if (query.length > 4096) {
    throw new WorkspaceCatalogHostError(
      422,
      "WORKSPACE_CATALOG_QUERY_INVALID",
      "The catalog search clue is too long.",
    );
  }
  const result: Record<string, unknown> = {
    query,
    limit: 20,
  };
  if (typeof body.date === "string" && body.date) {
    const date = new Date(`${body.date}T00:00:00.000Z`);
    if (!Number.isNaN(date.getTime())) {
      result.modifiedAfter = new Date(
        date.getTime() - 7 * 24 * 60 * 60 * 1000,
      ).toISOString();
      result.modifiedBefore = new Date(
        date.getTime() + 7 * 24 * 60 * 60 * 1000,
      ).toISOString();
    }
  }
  return result;
};

const readBody = async (request: NextRequest) => {
  const body = await request.json().catch(() => undefined);
  if (
    body === undefined ||
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    throw new WorkspaceCatalogHostError(
      422,
      "WORKSPACE_CATALOG_BODY_INVALID",
      "The catalog request body is invalid.",
    );
  }
  return body as Record<string, unknown>;
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    const connection = await readWorkspaceCatalogConnection();
    const scope = await authenticatedCatalogScope(request, connection);
    const { path } = await context.params;
    if (path[0] === "status" && path.length === 1) {
      return NextResponse.json({
        accountId: scope.accountId,
        workspaceId: scope.workspaceId,
        expiresAt: connection.expiresAt,
      });
    }
    if (
      path[0] === "attachments" &&
      path.length === 2 &&
      idPattern.test(path[1])
    ) {
      requireWorkspace(request, scope.workspaceId);
      const ifMatch = request.headers.get("if-match");
      const upstream = await requestWorkspaceCatalogHost({
        connection,
        method: "GET",
        path: `/v1/private-catalog/attachments/${encodeURIComponent(path[1])}`,
        headers: ifMatch ? { "if-match": ifMatch } : {},
        signal: request.signal,
      });
      return upstreamResponse(upstream, "resolution");
    }
    return NextResponse.json(
      { code: "WORKSPACE_CATALOG_PATH_INVALID" },
      { status: 404 },
    );
  } catch (error) {
    return publicError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    const connection = await readWorkspaceCatalogConnection();
    const scope = await authenticatedCatalogScope(request, connection);
    const { path } = await context.params;
    const body = await readBody(request);
    requireWorkspace(request, scope.workspaceId, body);
    let upstreamPath: string;
    let upstreamBody: Record<string, unknown>;
    const headers: Record<string, string> = {};
    if (path[0] === "search" && path.length === 1) {
      upstreamPath = "/v1/private-catalog/search";
      upstreamBody = normalizedSearchBody(body);
    } else if (path[0] === "attachments" && path.length === 1) {
      const idempotencyKey = request.headers.get("idempotency-key");
      if (!idempotencyKey) {
        throw new WorkspaceCatalogHostError(
          422,
          "WORKSPACE_CATALOG_IDEMPOTENCY_REQUIRED",
          "An idempotency key is required.",
        );
      }
      if (!idPattern.test(idempotencyKey)) {
        throw new WorkspaceCatalogHostError(
          422,
          "WORKSPACE_CATALOG_IDEMPOTENCY_INVALID",
          "The idempotency key is invalid.",
        );
      }
      const selection =
        typeof body.selection === "object" &&
        body.selection !== null &&
        !Array.isArray(body.selection)
          ? (body.selection as Record<string, unknown>)
          : {};
      if (
        typeof body.fileId !== "string" ||
        !idPattern.test(body.fileId) ||
        typeof body.expectedVersion !== "number" ||
        !Number.isSafeInteger(body.expectedVersion) ||
        body.expectedVersion < 1
      ) {
        throw new WorkspaceCatalogHostError(
          422,
          "WORKSPACE_CATALOG_ATTACHMENT_INVALID",
          "The attachment file and version are invalid.",
        );
      }
      const pageValues = [
        selection.page,
        selection.startPage,
        selection.endPage,
      ].filter((value) => value !== undefined);
      if (
        pageValues.some(
          (value) =>
            typeof value !== "number" ||
            !Number.isSafeInteger(value) ||
            value < 1,
        ) ||
        (selection.page !== undefined &&
          (selection.startPage !== undefined ||
            selection.endPage !== undefined)) ||
        (selection.startPage === undefined) !==
          (selection.endPage === undefined) ||
        (typeof selection.startPage === "number" &&
          typeof selection.endPage === "number" &&
          selection.startPage > selection.endPage)
      ) {
        throw new WorkspaceCatalogHostError(
          422,
          "WORKSPACE_CATALOG_SELECTION_INVALID",
          "Select one page or an inclusive page range.",
        );
      }
      upstreamPath = "/v1/private-catalog/attachments";
      upstreamBody = {
        fileId: body.fileId,
        expectedVersion: body.expectedVersion,
        ...(typeof selection.page === "number" ? { page: selection.page } : {}),
        ...(typeof selection.startPage === "number"
          ? { startPage: selection.startPage }
          : {}),
        ...(typeof selection.endPage === "number"
          ? { endPage: selection.endPage }
          : {}),
      };
      headers["idempotency-key"] = idempotencyKey;
    } else {
      return NextResponse.json(
        { code: "WORKSPACE_CATALOG_PATH_INVALID" },
        { status: 404 },
      );
    }
    const upstream = await requestWorkspaceCatalogHost({
      connection,
      method: "POST",
      path: upstreamPath,
      body: upstreamBody,
      headers,
      signal: request.signal,
    });
    return upstreamResponse(
      upstream,
      path[0] === "search" ? "search" : "reference",
    );
  } catch (error) {
    return publicError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    const connection = await readWorkspaceCatalogConnection();
    const scope = await authenticatedCatalogScope(request, connection);
    const { path } = await context.params;
    if (
      path[0] !== "attachments" ||
      path.length !== 2 ||
      !idPattern.test(path[1])
    ) {
      return NextResponse.json(
        { code: "WORKSPACE_CATALOG_PATH_INVALID" },
        { status: 404 },
      );
    }
    requireWorkspace(request, scope.workspaceId);
    const ifMatch = request.headers.get("if-match");
    if (!ifMatch) {
      throw new WorkspaceCatalogHostError(
        412,
        "WORKSPACE_CATALOG_VERSION_REQUIRED",
        "An exact ETag is required.",
      );
    }
    const idempotencyKey = request.headers.get("idempotency-key");
    const upstream = await requestWorkspaceCatalogHost({
      connection,
      method: "DELETE",
      path: `/v1/private-catalog/attachments/${encodeURIComponent(path[1])}`,
      headers: {
        "if-match": ifMatch,
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      signal: request.signal,
    });
    return upstreamResponse(upstream, "reference");
  } catch (error) {
    return publicError(error);
  }
}
