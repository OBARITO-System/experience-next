import { validatePlatformPath } from "./platform-gateway.ts";

export type ProductServiceMutation = "POST" | "PATCH" | "DELETE";

export type ProductServiceRequestOptions = {
  path: readonly string[];
  method?: "GET" | ProductServiceMutation;
  body?: unknown;
  idempotencyKey?: string;
  expectedVersion?: string;
  signal?: AbortSignal;
};

export type ProductServiceErrorBody = {
  code: string;
  detail?: string;
};

export class ProductServiceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly detail?: string;

  constructor(status: number, body: ProductServiceErrorBody) {
    super(body.detail ?? body.code);
    this.name = "ProductServiceError";
    this.status = status;
    this.code = body.code;
    if (body.detail !== undefined) this.detail = body.detail;
  }
}

type Fetcher = typeof fetch;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readErrorBody = (value: unknown): ProductServiceErrorBody => {
  if (!isRecord(value)) return { code: "PRODUCT_SERVICE_ERROR" };
  return {
    code: typeof value.code === "string" ? value.code : "PRODUCT_SERVICE_ERROR",
    ...(typeof value.detail === "string" ? { detail: value.detail } : {}),
  };
};

export const requestProductService = async <T>(
  options: ProductServiceRequestOptions,
  fetcher: Fetcher = fetch,
) => {
  if (!validatePlatformPath(options.path)) {
    throw new Error("Invalid product service path.");
  }
  const method = options.method ?? "GET";
  const headers = new Headers({ accept: "application/json" });
  if (method !== "GET") {
    if (
      !options.idempotencyKey ||
      options.idempotencyKey.length < 8 ||
      options.idempotencyKey.length > 200
    ) {
      throw new Error("A bounded idempotency key is required for mutations.");
    }
    headers.set("idempotency-key", options.idempotencyKey);
    headers.set("content-type", "application/json");
  }
  if (options.expectedVersion !== undefined) {
    headers.set("if-match", options.expectedVersion);
  }
  const response = await fetcher(
    `/api/platform/${options.path.map(encodeURIComponent).join("/")}`,
    {
      method,
      headers,
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    },
  );
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new ProductServiceError(response.status, readErrorBody(payload));
  }
  return {
    data: payload as T,
    ...(response.headers.has("etag")
      ? { version: response.headers.get("etag")! }
      : {}),
  };
};
