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
  const { createTaskDraft, addTaskDraftSources } = await import(
    "../lib/task-draft.ts"
  );
  const draft = createTaskDraft({
    owner: { kind: "authenticated", id: "account-1" },
    action: "create-workspace-task",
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
});

