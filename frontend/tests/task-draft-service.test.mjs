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

test("completed-record child mutations require the parent ETag", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createCompletedRecordChange,
    createTaskDraft,
    settleTaskDraftExecution,
  } = await import("../lib/task-draft.ts");
  const { taskDraftServiceRequest } = await import(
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
  const completed = settleTaskDraftExecution(executing, executing.execution.id, {
    status: "completed",
    receiptId: "receipt-1",
    version: '"12"',
  });
  const child = createCompletedRecordChange(completed, "cancel");
  const childConfirmed = confirmTaskDraft(child);
  const childExecuting = beginTaskDraftExecution(
    childConfirmed,
    childConfirmed.confirmation.id,
  );
  const request = taskDraftServiceRequest(childExecuting);

  assert.equal(request.expectedVersion, '"12"');
  assert.equal(request.body.parentExecutionId, executing.execution.id);
  assert.equal(request.body.completionAction, "cancel");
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
      version: '"7"',
    }),
  });
  assert.equal(completed.state, "completed");
  assert.equal(completed.execution.receiptId, "receipt-1");
  assert.equal(completed.execution.version, '"7"');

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
  await Promise.all([
    executeTaskDraftService(executing, { requester, storage }),
    executeTaskDraftService(executing, { requester, storage }),
  ]);
  const persisted = activeTaskDraft(owner, undefined, {}, storage);
  await executeTaskDraftService(persisted, { requester, storage });

  assert.equal(calls, 1);
  assert.equal(persisted.execution.dispatchStatus, "settled");
});

test("accepted and interrupted operations reconcile with the same idempotency key", async () => {
  const {
    activeTaskDraft,
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const {
    executeTaskDraftService,
    reconcileTaskDraftService,
  } = await import("../lib/task-draft-service.ts");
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
  const keys = [];
  const accepted = await executeTaskDraftService(executing, {
    storage,
    requester: async (request) => {
      keys.push(request.idempotencyKey);
      return { data: { status: "accepted", taskId: "job-1" } };
    },
  });
  assert.equal(accepted.state, "executing");

  const completed = await reconcileTaskDraftService(accepted, {
    storage,
    requester: async (request) => {
      keys.push(request.idempotencyKey);
      return {
        data: { status: "completed", receiptId: "receipt-1" },
        version: '"3"',
      };
    },
  });
  assert.equal(completed.state, "completed");
  assert.deepEqual(keys, [
    executing.execution.idempotencyKey,
    executing.execution.idempotencyKey,
  ]);

  const persisted = activeTaskDraft(owner, undefined, {}, storage);
  assert.equal(persisted.execution.receiptId, "receipt-1");
});

test("late reconciliation never reactivates a newer scoped draft", async () => {
  const {
    activeTaskDraft,
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const { reconcileTaskDraftService } = await import(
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
      activeWorkspaceId: "workspace-1",
      values: {
        taskTitle: "Old request",
        taskDetails: "Inspect the old request.",
        projectReference: "project-1",
      },
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  saveTaskDraft(executing, storage);
  let release;
  const response = new Promise((resolve) => {
    release = resolve;
  });
  const pending = reconcileTaskDraftService(executing, {
    storage,
    requester: async () => response,
  });
  const newer = createTaskDraft({
    owner,
    action: "create-workspace-task",
    activeWorkspaceId: "workspace-1",
    values: {
      taskTitle: "New request",
      taskDetails: "Inspect the new request.",
      projectReference: "project-1",
    },
  });
  saveTaskDraft(newer, storage);
  release({
    data: { status: "completed", receiptId: "late-receipt" },
    version: '"8"',
  });
  const result = await pending;

  assert.equal(result.id, newer.id);
  assert.equal(result.values.taskTitle, "New request");
  assert.equal(
    activeTaskDraft(
      owner,
      undefined,
      { activeWorkspaceId: "workspace-1" },
      storage,
    ).id,
    newer.id,
  );
});

test("authoritative 2xx failure statuses are not misclassified as pending", async () => {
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
      action: "register-business",
      values: {
        businessName: "Rahman Electrical",
        contactName: "Rahman",
        serviceType: "Electrical services",
        serviceArea: "Laksam",
      },
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  const failed = await executeTaskDraftService(executing, {
    requester: async () => ({
      data: { status: "rejected", detail: "Missing authorization." },
    }),
  });

  assert.equal(failed.state, "failed");
  assert.match(failed.execution.error, /Missing authorization/);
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

