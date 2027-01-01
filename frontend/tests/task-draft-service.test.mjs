import assert from "node:assert/strict";
import { test } from "node:test";

const owner = { kind: "guest", id: "guest-service" };

test("task execution uses the authoritative service client without identity or history", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
  } = await import("../lib/task-draft.ts");
  const { taskDraftServiceRequest } = await import(
    "../lib/task-draft-service.ts"
  );
  const confirmed = confirmTaskDraft(
    createTaskDraft({
      owner,
      action: "register-business",
      values: {
        businessName: "Rahman Electrical",
        contactName: "Rahman",
        serviceType: "Electrical services",
        serviceArea: "Laksam",
      },
      sourceRefs: [
        { id: "document-1", kind: "document", title: "Request details" },
      ],
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  const request = taskDraftServiceRequest(executing);

  assert.deepEqual(request.path, ["service-requests"]);
  assert.equal(request.method, "POST");
  assert.equal(request.idempotencyKey, executing.execution.idempotencyKey);
  assert.equal(request.body.owner, undefined);
  assert.equal(request.body.history, undefined);
  assert.equal(request.body.inputs, undefined);
  assert.deepEqual(request.body.sourceRefs, [
    { id: "document-1", kind: "document", title: "Request details" },
  ]);
});

test("service execution claims completion only with a real receipt identifier", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
  } = await import("../lib/task-draft.ts");
  const { executeTaskDraftService } = await import(
    "../lib/task-draft-service.ts"
  );
  const confirmed = confirmTaskDraft(
    createTaskDraft({
      owner,
      action: "create-workspace-task",
      values: {
        taskTitle: "Review request",
        taskDetails: "Inspect the request.",
        projectReference: "project-1",
      },
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );

  const accepted = await executeTaskDraftService(executing, {
    requester: async () => ({ data: { status: "accepted", id: "job-1" } }),
  });
  assert.equal(accepted.state, "executing");
  assert.equal(accepted.execution.receiptId, undefined);

  const completed = await executeTaskDraftService(executing, {
    requester: async () => ({
      data: { status: "completed", receiptId: "receipt-1" },
    }),
  });
  assert.equal(completed.state, "completed");
  assert.equal(completed.execution.receiptId, "receipt-1");

  const ambiguous = await executeTaskDraftService(executing, {
    requester: async () => ({ data: { status: "completed" } }),
  });
  assert.equal(ambiguous.state, "failed");
  assert.match(ambiguous.execution.error, /without a receipt identifier/);
});

test("persisted dispatch cursor prevents duplicate service execution", async () => {
  const {
    activeTaskDraft,
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const { executeTaskDraftService } = await import(
    "../lib/task-draft-service.ts"
  );
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const confirmed = confirmTaskDraft(
    createTaskDraft({
      owner,
      action: "create-workspace-task",
      values: {
        taskTitle: "Review request",
        taskDetails: "Inspect the request.",
        projectReference: "project-1",
      },
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  saveTaskDraft(executing, storage);
  let calls = 0;
  const requester = async () => {
    calls += 1;
    return { data: { status: "accepted", id: "job-1" } };
  };
  await executeTaskDraftService(executing, { requester, storage });
  const persisted = activeTaskDraft(owner, undefined, {}, storage);
  await executeTaskDraftService(persisted, { requester, storage });

  assert.equal(calls, 1);
  assert.equal(persisted.execution.dispatchStatus, "settled");
});

test("late settlement cannot overwrite a newer scoped draft revision", async () => {
  const {
    activeTaskDraft,
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const { executeTaskDraftService } = await import(
    "../lib/task-draft-service.ts"
  );
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  let release;
  const response = new Promise((resolve) => {
    release = resolve;
  });
  const confirmed = confirmTaskDraft(
    createTaskDraft({
      owner,
      action: "create-workspace-task",
      activeWorkspaceId: "workspace-1",
      values: {
        taskTitle: "Review request",
        taskDetails: "Inspect the request.",
        projectReference: "project-1",
      },
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  saveTaskDraft(executing, storage);

  const pending = executeTaskDraftService(executing, {
    storage,
    requester: async () => response,
  });
  await Promise.resolve();
  const started = activeTaskDraft(
    owner,
    undefined,
    { activeWorkspaceId: "workspace-1" },
    storage,
  );
  saveTaskDraft(
    {
      ...started,
      revision: started.revision + 1,
      state: "cancelled",
      updatedAt: new Date().toISOString(),
    },
    storage,
  );
  release({ data: { status: "completed", receiptId: "late-receipt" } });
  await pending;

  const current = activeTaskDraft(
    owner,
    undefined,
    { activeWorkspaceId: "workspace-1" },
    storage,
  );
  assert.equal(current.state, "cancelled");
  assert.equal(current.execution.receiptId, undefined);
  assert.equal(
    [...values.values()].some(
      (value) =>
        typeof value === "string" && value.includes("late-receipt"),
    ),
    true,
  );
});

