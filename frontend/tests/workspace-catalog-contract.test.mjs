import assert from "node:assert/strict";
import test from "node:test";

test("workspace catalog client preserves scope and ETag preconditions", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const calls = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ input: String(input), init });
    if (String(input).endsWith("/search")) {
      return Response.json({
        candidates: [
          {
            fileId: "file-1",
            sourceId: "source-1",
            filename: "Quarterly report.pdf",
            mediaType: "application/pdf",
            modifiedAt: "2027-01-01T00:00:00.000Z",
            version: 3,
            pageCount: 2,
            score: 1,
            duplicate: false,
            match: "content",
            processState: "ready",
            passages: [{ page: 2, start: 0, end: 12, preview: "PAGE TWO" }],
          },
        ],
        ambiguous: false,
        offline: true,
        searchedAt: "2027-01-02T00:00:00.000Z",
      });
    }
    if (String(input).includes("/attachments/")) {
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return Response.json({
        referenceId: "attachment-1",
        fileId: "file-1",
        version: 3,
        etag: '"attachment-v3"',
        selection: { page: 2 },
        mediaType: "application/pdf",
        filename: "Quarterly report.pdf",
        passages: [{ page: 2, text: "PAGE TWO" }],
      });
    }
    return Response.json(
      {
        referenceId: "attachment-1",
        fileId: "file-1",
        sourceId: "source-1",
        accountId: "account-1",
        workspaceId: "workspace-1",
        version: 3,
        selection: { page: 2 },
        etag: '"attachment-v3"',
      },
      { status: 201 },
    );
  };

  const { workspaceCatalogContract } =
    await import("../lib/workspace-catalog-contract.ts");
  await workspaceCatalogContract.search({
    workspaceId: "workspace-1",
    clue: "quarterly",
    content: "page two",
    approximateDate: "2027-01-02",
  });
  await workspaceCatalogContract.attach({
    workspaceId: "workspace-1",
    fileId: "file-1",
    expectedVersion: 3,
    selection: { page: 2 },
    idempotencyKey: "attach-page-two",
  });
  await workspaceCatalogContract.retrieve({
    workspaceId: "workspace-1",
    referenceId: "attachment-1",
    etag: '"attachment-v3"',
  });
  await workspaceCatalogContract.revoke({
    workspaceId: "workspace-1",
    referenceId: "attachment-1",
    etag: '"attachment-v3"',
    idempotencyKey: "revoke-page-two",
  });

  assert.equal(calls[0].input, "/api/workspace-catalog/search");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    workspaceId: "workspace-1",
    clue: "quarterly",
    content: "page two",
    date: "2027-01-02",
  });
  assert.equal(JSON.parse(calls[1].init.body).expectedVersion, 3);
  assert.deepEqual(JSON.parse(calls[1].init.body).selection, { page: 2 });
  assert.equal(
    new Headers(calls[1].init.headers).get("idempotency-key"),
    "attach-page-two",
  );
  assert.equal(
    new Headers(calls[2].init.headers).get("if-match"),
    '"attachment-v3"',
  );
  assert.match(calls[2].input, /workspaceId=workspace-1$/);
  assert.equal(
    new Headers(calls[3].init.headers).get("if-match"),
    '"attachment-v3"',
  );
  assert.equal(
    new Headers(calls[3].init.headers).get("idempotency-key"),
    "revoke-page-two",
  );
});

test("workspace catalog client preserves structured host failures", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () =>
    Response.json(
      {
        code: "stale_version",
        detail: "The selected file changed.",
      },
      { status: 412 },
    );
  const { WorkspaceCatalogError, workspaceCatalogContract } =
    await import("../lib/workspace-catalog-contract.ts");
  await assert.rejects(
    workspaceCatalogContract.attach({
      workspaceId: "workspace-1",
      fileId: "file-1",
      expectedVersion: 1,
      selection: { page: 1 },
      idempotencyKey: "stale-selection",
    }),
    (error) =>
      error instanceof WorkspaceCatalogError &&
      error.status === 412 &&
      error.code === "stale_version",
  );
});

test("workspace catalog idempotency keys are deterministic and bounded", async () => {
  const { workspaceCatalogIdempotencyKey } =
    await import("../lib/workspace-catalog-contract.ts");
  const attach = await workspaceCatalogIdempotencyKey("attach", [
    "draft-1",
    "file-1",
    7,
    2,
  ]);
  const repeated = await workspaceCatalogIdempotencyKey("attach", [
    "draft-1",
    "file-1",
    7,
    2,
  ]);
  const changed = await workspaceCatalogIdempotencyKey("attach", [
    "draft-1",
    "file-1",
    7,
    3,
  ]);
  assert.equal(attach, repeated);
  assert.notEqual(attach, changed);
  assert.match(attach, /^obarito:attach:[a-f0-9]{64}$/);
  assert.ok(attach.length <= 200);
});
