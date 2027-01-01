import assert from "node:assert/strict";
import test from "node:test";

test("product service mutations carry idempotency and version preconditions", async () => {
  const { requestProductService } =
    await import("../lib/product-service-client.ts");
  let request;
  const fetcher = async (input, init) => {
    request = { input: String(input), init };
    return Response.json(
      { id: "request-1", state: "submitted", duplicate: false },
      { status: 201, headers: { etag: '"service-request-v3"' } },
    );
  };

  const result = await requestProductService(
    {
      path: ["service-requests", "request-1", "actions"],
      method: "POST",
      idempotencyKey: "fixture-operation-1",
      expectedVersion: '"service-request-v2"',
      body: { action: "submit", expectedVersion: 2 },
    },
    fetcher,
  );

  assert.equal(
    request.input,
    "/api/platform/service-requests/request-1/actions",
  );
  assert.equal(request.init.method, "POST");
  const headers = new Headers(request.init.headers);
  assert.equal(headers.get("idempotency-key"), "fixture-operation-1");
  assert.equal(headers.get("if-match"), '"service-request-v2"');
  assert.deepEqual(result, {
    data: { id: "request-1", state: "submitted", duplicate: false },
    version: '"service-request-v3"',
  });
});

test("product service client fails closed on invalid mutations", async () => {
  const { requestProductService } =
    await import("../lib/product-service-client.ts");
  await assert.rejects(
    requestProductService(
      {
        path: ["business", "organizations"],
        method: "POST",
        idempotencyKey: "short",
        body: { legalName: "Fixture" },
      },
      async () => assert.fail("invalid mutation must not be sent"),
    ),
    /idempotency key/,
  );
  await assert.rejects(
    requestProductService(
      { path: ["admin", "token"], method: "GET" },
      async () => assert.fail("invalid path must not be sent"),
    ),
    /Invalid product service path/,
  );
});

test("product service client preserves structured authorization failures", async () => {
  const { ProductServiceError, requestProductService } =
    await import("../lib/product-service-client.ts");
  await assert.rejects(
    requestProductService(
      { path: ["government", "applications"] },
      async () =>
        Response.json(
          { code: "forbidden", detail: "Reviewer is out of jurisdiction." },
          { status: 403 },
        ),
    ),
    (error) =>
      error instanceof ProductServiceError &&
      error.status === 403 &&
      error.code === "forbidden" &&
      error.detail === "Reviewer is out of jurisdiction.",
  );
});
