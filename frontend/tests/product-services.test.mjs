import assert from "node:assert/strict";
import { test } from "node:test";

test("direct product routes use allowlisted real service resources", async () => {
  const { PRODUCT_SERVICES } = await import("../lib/product-services.ts");
  const { validatePlatformPath } = await import("../lib/platform-gateway.ts");

  for (const definition of Object.values(PRODUCT_SERVICES)) {
    assert.ok(definition.sections.length > 0);
    for (const section of definition.sections) {
      assert.equal(
        validatePlatformPath(section.path),
        true,
        `${section.path.join("/")} must be an allowlisted gateway path`,
      );
    }
  }
  assert.deepEqual(
    Object.values(PRODUCT_SERVICES).map((item) => item.draftAction),
    [
      "register-business",
      "prepare-government-submission",
      "contribute-trust",
      "create-workspace-task",
    ],
  );
});

test("direct route sources keep private content out of references", async () => {
  const {
    addTaskDraftSources,
    createTaskDraft,
    readTaskDraft,
    removeTaskDraftSource,
    undoTaskDraft,
  } = await import("../lib/task-draft.ts");
  const draft = createTaskDraft({
    owner: { kind: "authenticated", id: "account-1" },
    action: "create-workspace-task",
    activeWorkspaceId: "workspace-1",
  });
  const next = addTaskDraftSources(draft, [
    {
      id: "document-42",
      kind: "document",
      title: "Service request",
      page: 3,
    },
  ]);

  assert.deepEqual(next.sourceRefs, [
    {
      id: "document-42",
      kind: "document",
      title: "Service request",
      page: 3,
    },
  ]);
  assert.equal(JSON.stringify(next.sourceRefs).includes("C:\\\\"), false);

  const reference = addTaskDraftSources(draft, [
    {
      id: "attachment-1",
      kind: "document",
      title: "Quarterly report.pdf",
      page: 2,
      fileId: "file-1",
      sourceId: "source-1",
      accountId: "account-1",
      workspaceId: "workspace-1",
      version: 7,
      etag: '"attachment-v7"',
    },
  ]);
  assert.equal(reference.sourceRefs[0].fileId, "file-1");
  assert.equal(reference.sourceRefs[0].etag, '"attachment-v7"');
  assert.equal(undoTaskDraft(reference).sourceRefs.length, 0);
  const recovered = structuredClone(reference);
  recovered.sourceRefs[0].accountId = "account-2";
  assert.equal(readTaskDraft(recovered, reference.owner), undefined);
  assert.equal(
    removeTaskDraftSource(reference, "attachment-1").sourceRefs.length,
    0,
  );
  assert.throws(
    () =>
      addTaskDraftSources(draft, [
        {
          id: "attachment-2",
          kind: "document",
          fileId: "file-2",
          sourceId: "source-1",
          accountId: "account-2",
          workspaceId: "workspace-1",
          version: 1,
          etag: '"wrong-account"',
        },
      ]),
    /active authenticated workspace/,
  );
  assert.throws(
    () =>
      createTaskDraft({
        owner: { kind: "authenticated", id: "account-1" },
        action: "create-workspace-task",
        activeWorkspaceId: "workspace-1",
        sourceRefs: [
          {
            id: "attachment-3",
            kind: "document",
            fileId: "file-3",
            sourceId: "source-1",
            accountId: "account-1",
            workspaceId: "workspace-2",
            version: 1,
            etag: '"wrong-workspace"',
          },
        ],
      }),
    /active authenticated workspace/,
  );
});

test("manual pages reconcile only drafts executing at page initialization", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../components/product-service-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /useRef<string \| undefined>\(\s*draft\.state === "executing"/,
  );
  assert.match(source, /interruptedExecution\.current !== executionId/);
  assert.match(source, /onClick=\{\(\) => void reconcile\(\)\}/);
  assert.match(
    source,
    /draft\.state === "executing"\s*\?\s*draft\.execution\?\.id\s*:\s*draft\.revision/,
  );
});
