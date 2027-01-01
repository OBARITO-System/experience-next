import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const JSON_TYPE = "application/json";
const SESSION_COOKIE = "obarito_session";
const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const MAX_CONNECTION_BYTES = 64 * 1024;

export type WorkspaceCatalogHostConnection = {
  baseUrl: string;
  accessToken: string;
  expiresAt: string;
  scope: {
    accountId: string;
    workspaceId: string;
  };
  sourceId: string;
};

export class WorkspaceCatalogHostError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "WorkspaceCatalogHostError";
    this.status = status;
    this.code = code;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const validScopeId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 200 &&
  !value.includes("/") &&
  !value.includes("\\");

const loopbackBaseUrl = (value: unknown) => {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "http:" ||
      !["127.0.0.1", "::1", "[::1]", "localhost"].includes(url.hostname)
    ) {
      return;
    }
    return url.origin;
  } catch {
    return;
  }
};

export const workspaceConnectionPath = () =>
  join(
    process.env.OBARITO_HOST_STATE_ROOT ??
      join(homedir(), ".obarito", "clients", "private-catalog"),
    "experience-connection.json",
  );

export const readWorkspaceCatalogConnection = async (
  path = workspaceConnectionPath(),
  now = Date.now(),
): Promise<WorkspaceCatalogHostConnection> => {
  let file;
  try {
    file = await stat(/*turbopackIgnore: true*/ path);
  } catch {
    throw new WorkspaceCatalogHostError(
      503,
      "WORKSPACE_CATALOG_HOST_UNAVAILABLE",
      "The authenticated local catalog host is not connected.",
    );
  }
  if (!file.isFile() || file.size <= 0 || file.size > MAX_CONNECTION_BYTES) {
    throw new WorkspaceCatalogHostError(
      503,
      "WORKSPACE_CATALOG_CONNECTION_INVALID",
      "The local catalog connection is invalid.",
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(await readFile(/*turbopackIgnore: true*/ path, "utf8"));
  } catch {
    throw new WorkspaceCatalogHostError(
      503,
      "WORKSPACE_CATALOG_CONNECTION_INVALID",
      "The local catalog connection is invalid.",
    );
  }
  if (!isRecord(body) || !isRecord(body.scope)) {
    throw new WorkspaceCatalogHostError(
      503,
      "WORKSPACE_CATALOG_CONNECTION_INVALID",
      "The local catalog connection is invalid.",
    );
  }
  const baseUrl = loopbackBaseUrl(body.baseUrl);
  const expiresAtValue =
    typeof body.expiresAt === "string" ? body.expiresAt : undefined;
  const expiresAt = expiresAtValue ? Date.parse(expiresAtValue) : NaN;
  if (
    !baseUrl ||
    typeof body.accessToken !== "string" ||
    body.accessToken.length < 16 ||
    body.accessToken.length > 4096 ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now ||
    !validScopeId(body.scope.accountId) ||
    !validScopeId(body.scope.workspaceId) ||
    !validScopeId(body.sourceId)
  ) {
    throw new WorkspaceCatalogHostError(
      503,
      "WORKSPACE_CATALOG_CONNECTION_EXPIRED",
      "The local catalog connection expired or is invalid.",
    );
  }
  return {
    baseUrl,
    accessToken: body.accessToken,
    expiresAt: expiresAtValue!,
    scope: {
      accountId: body.scope.accountId,
      workspaceId: body.scope.workspaceId,
    },
    sourceId: body.sourceId,
  };
};

export type AuthenticatedCatalogScope = {
  accountId: string;
  workspaceId: string;
};

export const authenticatedCatalogScope = async (
  request: Request,
  connection: WorkspaceCatalogHostConnection,
): Promise<AuthenticatedCatalogScope> => {
  const session = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  if (!session || !EXPERIENCE_URL) {
    throw new WorkspaceCatalogHostError(
      401,
      "PLATFORM_SESSION_REQUIRED",
      "An authenticated Platform session is required.",
    );
  }
  let response: Response;
  try {
    response = await fetch(new URL("/api/auth/refresh", EXPERIENCE_URL), {
      method: "POST",
      headers: {
        accept: JSON_TYPE,
        "content-type": JSON_TYPE,
        cookie: `${SESSION_COOKIE}=${session}`,
      },
      body: "{}",
      redirect: "error",
      signal: request.signal,
    });
  } catch {
    throw new WorkspaceCatalogHostError(
      503,
      "PLATFORM_UNAVAILABLE",
      "The authorized account scope is unavailable.",
    );
  }
  if (!response.ok) {
    throw new WorkspaceCatalogHostError(
      401,
      "PLATFORM_SESSION_REQUIRED",
      "An authenticated Platform session is required.",
    );
  }
  const body = (await response.json().catch(() => undefined)) as
    | { user?: Record<string, unknown> }
    | undefined;
  const accountId = body?.user?.id ?? body?.user?.userId;
  if (
    body?.user?.obaritoKind === "guest" ||
    !validScopeId(accountId) ||
    accountId !== connection.scope.accountId
  ) {
    throw new WorkspaceCatalogHostError(
      403,
      "WORKSPACE_CATALOG_SCOPE_MISMATCH",
      "The local catalog connection belongs to another account.",
    );
  }
  return {
    accountId: connection.scope.accountId,
    workspaceId: connection.scope.workspaceId,
  };
};

export type WorkspaceCatalogHostRequest = {
  connection: WorkspaceCatalogHostConnection;
  method: "GET" | "POST" | "DELETE";
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
};

export const requestWorkspaceCatalogHost = async ({
  connection,
  method,
  path,
  body,
  headers = {},
  fetcher = fetch,
  signal,
}: WorkspaceCatalogHostRequest) => {
  if (!path.startsWith("/v1/private-catalog/")) {
    throw new WorkspaceCatalogHostError(
      400,
      "WORKSPACE_CATALOG_PATH_INVALID",
      "The local catalog path is invalid.",
    );
  }
  return fetcher(`${connection.baseUrl}${path}`, {
    method,
    headers: {
      accept: JSON_TYPE,
      authorization: `Bearer ${connection.accessToken}`,
      ...(body !== undefined ? { "content-type": JSON_TYPE } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
    ...(signal ? { signal } : {}),
  });
};
