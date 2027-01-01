import assert from "node:assert/strict";
import { test } from "node:test";

const owner = { kind: "guest", id: "guest-123" };

const createMemoryStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};

test("Rahman electrical registration extracts out-of-order values and asks one useful question", async () => {
  const {
    applyTaskDraftInput,
    createTaskDraft,
    taskDraftReadback,
  } = await import("../lib/task-draft.ts");
  const draft = createTaskDraft({
    owner,
    action: "register-business",
  });
  const collected = applyTaskDraftInput(
    draft,
    "Register Rahman electrical shop in Laksam.",
    "message-1",
  );

  assert.equal(collected.state, "ready");
  assert.equal(collected.values.businessName, "Rahman electrical shop");
  assert.equal(collected.values.contactName, "Rahman");
  assert.equal(collected.values.serviceType, "Electrical services");
  assert.equal(collected.values.serviceArea, "Laksam");
  assert.equal(collected.values.recipient, "OBARITO Business");
  assert.match(taskDraftReadback(collected), /Laksam/);

  const missing = createTaskDraft({
    owner,
    action: "register-business",
    values: {
      businessName: "Rahman Electrical",
      serviceType: "Electrical services",
      serviceArea: "Laksam",
    },
  });
  const { nextTaskDraftQuestion } = await import("../lib/task-draft.ts");
  assert.equal(
    nextTaskDraftQuestion(missing),
    "Who is the responsible person for this request?",
  );
});

test("explicit corrections replace values and edited messages remove stale extraction", async () => {
  const {
    applyTaskDraftInput,
    createTaskDraft,
  } = await import("../lib/task-draft.ts");
  let draft = createTaskDraft({
    owner,
    action: "register-business",
  });
  draft = applyTaskDraftInput(
    draft,
    "Register Rahman electrical shop in Laksam.",
    "same-message",
  );
  draft = applyTaskDraftInput(
    draft,
    "Change the service area to Laksham.",
    "message-2",
  );

  assert.equal(draft.values.serviceArea, "Laksham");
  assert.equal(draft.state, "ready");

  draft = applyTaskDraftInput(
    draft,
    "Change the business name to Rahman Electric.",
    "message-3",
  );
  assert.equal(draft.values.businessName, "Rahman Electric");

  draft = applyTaskDraftInput(
    draft,
    "Register Rahman shop in Laksam.",
    "same-message",
  );
  assert.equal(draft.values.businessName, "Rahman Electric");
  assert.equal(
    draft.inputs.filter((input) => input.messageId === "same-message").length,
    1,
  );
});

test("contradictions are clarified without silently replacing known values", async () => {
  const {
    applyTaskDraftInput,
    createTaskDraft,
  } = await import("../lib/task-draft.ts");
  let draft = createTaskDraft({
    owner,
    action: "register-business",
  });
  draft = applyTaskDraftInput(
    draft,
    "Register Rahman electrical shop in Laksam.",
    "message-1",
  );
  draft = applyTaskDraftInput(
    draft,
    "The service area is Dhaka.",
    "message-2",
  );

  assert.equal(draft.values.serviceArea, "Laksam");
  assert.deepEqual(draft.uncertain, ["serviceArea"]);
  assert.equal(draft.state, "clarification");
});

test("confirmation rejects stale revisions and execution is idempotent", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const complete = createTaskDraft({
    owner,
    action: "register-business",
    values: {
      businessName: "Rahman Electrical",
      contactName: "Rahman",
      serviceType: "Electrical services",
      serviceArea: "Laksam",
    },
  });
  const confirmed = confirmTaskDraft(complete);
  const changed = updateTaskDraft(
    confirmed,
    { serviceArea: "Cumilla" },
    "recipient requested correction",
  );

  assert.throws(
    () =>
      beginTaskDraftExecution(
        changed,
        confirmed.confirmation.id,
      ),
    /stale/,
  );

  const reconfirmed = confirmTaskDraft(changed);
  const executing = beginTaskDraftExecution(
    reconfirmed,
    reconfirmed.confirmation.id,
  );
  assert.equal(executing.state, "executing");
  assert.equal(executing.execution.idempotencyKey.startsWith("obarito-"), true);
  assert.throws(
    () =>
      beginTaskDraftExecution(
        executing,
        reconfirmed.confirmation.id,
      ),
    /stale/,
  );
});

test("pause, resume, cancellation, undo, and completed-record changes preserve records", async () => {
  const {
    cancelTaskDraft,
    createCompletedRecordChange,
    createTaskDraft,
    pauseTaskDraft,
    resumeTaskDraft,
    settleTaskDraftExecution,
    undoTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  let draft = createTaskDraft({
    owner,
    action: "create-workspace-task",
    values: {
      taskTitle: "Review Laksam request",
      taskDetails: "Inspect the service request.",
      projectReference: "project-1",
    },
  });
  draft = updateTaskDraft(draft, { taskTitle: "Review Rahman request" });
  draft = undoTaskDraft(draft);
  assert.equal(draft.values.taskTitle, "Review Laksam request");
  draft = pauseTaskDraft(draft);
  assert.equal(draft.state, "paused");
  draft = resumeTaskDraft(draft);
  assert.equal(draft.state, "ready");

  const executing = {
    ...draft,
    state: "executing",
    execution: {
      id: "execution-1",
      operation: "workspace.task.create",
      idempotencyKey: "obarito-1",
      status: "executing",
    },
  };
  const completed = settleTaskDraftExecution(executing, "execution-1", {
    status: "completed",
    receiptId: "receipt-1",
    version: '"1"',
  });
  assert.throws(() => cancelTaskDraft(completed), /completed records/i);
  const amendment = createCompletedRecordChange(completed, "amend");
  assert.notEqual(amendment.id, completed.id);
  assert.equal(amendment.parentExecutionId, "execution-1");
  assert.equal(amendment.completionAction, "amend");
  const noVersion = {
    ...completed,
    execution: { ...completed.execution, version: undefined },
  };
  assert.throws(
    () => createCompletedRecordChange(noVersion, "cancel"),
    /authoritative ETag/i,
  );
});

test("scoped persistence rejects private paths, secrets, cross-account records, and malformed data", async () => {
  const {
    activeTaskDraft,
    applyTaskDraftInput,
    createTaskDraft,
    listTaskDrafts,
    readTaskDraft,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
  const draft = createTaskDraft({
    owner,
    action: "register-business",
    values: {
      businessName: "Rahman Electrical",
      contactName: "Rahman",
      serviceType: "Electrical services",
      serviceArea: "Laksam",
    },
    sourceRefs: [
      {
        id: "document-1",
        kind: "document",
        title: "Registration details",
        page: 2,
      },
    ],
  });
  await saveTaskDraft(draft, storage);

  assert.equal(activeTaskDraft(owner, undefined, storage).id, draft.id);
  assert.equal(listTaskDrafts({ kind: "guest", id: "other" }, storage).length, 0);
  assert.equal(
    readTaskDraft(draft, { kind: "authenticated", id: "other" }),
    undefined,
  );
  assert.throws(
    () =>
      applyTaskDraftInput(
        draft,
        "The password is hunter2 and the OTP is 123456.",
        "secret-message",
      ),
    /never collected/,
  );
  assert.throws(
    () =>
      createTaskDraft({
        owner,
        action: "register-business",
        sourceRefs: [
          {
            id: "C:\\Users\\work\\private.txt",
            kind: "file",
          },
        ],
      }),
    /source reference/,
  );
});

test("failed execution retries with the same idempotency key", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    retryTaskDraftExecution,
    settleTaskDraftExecution,
  } = await import("../lib/task-draft.ts");
  const confirmed = confirmTaskDraft(
    createTaskDraft({
      owner,
      action: "create-workspace-task",
      values: {
        taskTitle: "Review request",
        taskDetails: "Inspect the task.",
        projectReference: "project-1",
      },
    }),
  );
  const executing = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  const failed = settleTaskDraftExecution(executing, executing.execution.id, {
    status: "failed",
    error: "Service unavailable.",
  });
  const retried = retryTaskDraftExecution(failed);

  assert.equal(retried.execution.id, executing.execution.id);
  assert.equal(
    retried.execution.idempotencyKey,
    executing.execution.idempotencyKey,
  );
  assert.equal(retried.state, "executing");
});

test("scope isolation keeps owner, organization, and workspace indexes distinct", async () => {
  const {
    activeTaskDraft,
    createTaskDraft,
    listTaskDrafts,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
  const base = createTaskDraft({
    owner,
    action: "register-business",
  });
  const scoped = createTaskDraft({
    owner,
    action: "register-business",
    activeOrganizationId: "organization-1",
    activeWorkspaceId: "workspace-1",
  });
  await saveTaskDraft(base, storage);
  await saveTaskDraft(scoped, storage);

  assert.equal(activeTaskDraft(owner, undefined, {}, storage).id, base.id);
  assert.equal(
    activeTaskDraft(
      owner,
      undefined,
      {
        activeOrganizationId: "organization-1",
        activeWorkspaceId: "workspace-1",
      },
      storage,
    ).id,
    scoped.id,
  );
  assert.equal(
    activeTaskDraft(
      owner,
      undefined,
      { activeOrganizationId: "organization-2" },
      storage,
    ),
    undefined,
  );
  assert.deepEqual(listTaskDrafts(owner, {}, storage).map((item) => item.id), [
    base.id,
  ]);
});

test("payload mutations invalidate confirmation and terminal operations reject edits", async () => {
  const {
    addTaskDraftSources,
    beginTaskDraftExecution,
    cancelTaskDraft,
    confirmTaskDraft,
    createTaskDraft,
    pauseTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const complete = createTaskDraft({
    owner,
    action: "register-business",
    values: {
      businessName: "Rahman Electrical",
      contactName: "Rahman",
      serviceType: "Electrical services",
      serviceArea: "Laksam",
    },
  });
  const confirmed = confirmTaskDraft(complete);
  const changed = addTaskDraftSources(confirmed, [
    { id: "record-1", kind: "record" },
  ]);
  assert.equal(changed.state, "ready");
  assert.equal(changed.confirmation, undefined);
  assert.throws(
    () =>
      beginTaskDraftExecution(
        changed,
        confirmed.confirmation.id,
      ),
    /stale/,
  );

  const reconfirmed = confirmTaskDraft(changed);
  const executing = beginTaskDraftExecution(
    reconfirmed,
    reconfirmed.confirmation.id,
  );
  assert.throws(
    () => updateTaskDraft(executing, { serviceArea: "Dhaka" }),
    /cannot be edited/i,
  );
  assert.throws(() => pauseTaskDraft(executing), /cannot be paused/i);
  assert.throws(() => cancelTaskDraft(executing), /already dispatched/i);
});

test("draft content rejects local paths and credential-like source metadata", async () => {
  const {
    createTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const draft = createTaskDraft({
    owner,
    action: "register-business",
  });
  assert.throws(
    () => updateTaskDraft(draft, { notes: "Open C:\\Users\\work\\private.txt" }),
    /credentials and recovery secrets/i,
  );
  assert.throws(
    () =>
      createTaskDraft({
        owner,
        action: "register-business",
        sourceRefs: [
          {
            id: "document-2",
            kind: "document",
            title: "\\\\server\\private\\request.pdf",
          },
        ],
      }),
    /source reference/i,
  );
});

test("completed conversational mutations remain immutable child requests", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    processConversationDraftInput,
    saveTaskDraft,
    settleTaskDraftExecution,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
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
    receiptId: "receipt-child-1",
    version: '"7"',
  });
  await saveTaskDraft(completed, storage);

  const result = await processConversationDraftInput(
    "amend completed record",
    owner,
    "message-amend",
    {},
    storage,
  );
  assert.equal(result.handled, true);
  assert.equal(result.draft.parentExecutionId, executing.execution.id);
  assert.equal(result.draft.parentExecutionVersion, '"7"');
  assert.equal(result.draft.completionAction, "amend");
  assert.notEqual(result.draft.id, completed.id);
});

test("an active draft does not consume unrelated chat or public search intent", async () => {
  const {
    createTaskDraft,
    processConversationDraftInput,
    saveTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
  await saveTaskDraft(
    createTaskDraft({
      owner,
      action: "register-business",
      values: {
        businessName: "Rahman Electrical",
      },
    }),
    storage,
  );

  assert.equal(
    (await processConversationDraftInput(
      "Find public electrical services in Laksam",
      owner,
      "search-message",
      {},
      storage,
    )).handled,
    false,
  );
  assert.equal(
    (await processConversationDraftInput(
      "What is the weather today?",
      owner,
      "general-message",
      {},
      storage,
    )).handled,
    false,
  );
  assert.equal(
    (await processConversationDraftInput(
      "The service area is Laksam.",
      owner,
      "field-message",
      {},
      storage,
    )).handled,
    true,
  );
});

test("persisted history restores exact confirmation and rejects unsafe snapshots", async () => {
  const {
    activeTaskDraft,
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    readTaskDraft,
    saveTaskDraft,
    undoTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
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
  const changed = updateTaskDraft(confirmed, {
    serviceArea: "Cumilla",
  });
  await saveTaskDraft(changed, storage);
  const recovered = activeTaskDraft(owner, undefined, {}, storage);
  assert.equal(recovered.history.at(-1).snapshot.confirmation.id, confirmed.confirmation.id);
  const undone = undoTaskDraft(recovered);
  assert.equal(undone.state, "ready");
  assert.equal(undone.confirmation, undefined);
  const reconfirmed = confirmTaskDraft(undone);
  const executing = beginTaskDraftExecution(
    reconfirmed,
    reconfirmed.confirmation.id,
  );
  assert.equal(executing.state, "executing");

  const unsafeHistory = {
    ...changed,
    history: [
      {
        revision: 0,
        reason: "unsafe",
        snapshot: {
          values: { notes: "C:\\Users\\work\\private.txt" },
          state: "clarification",
          missing: ["contactName"],
          uncertain: [],
        },
      },
    ],
  };
  assert.equal(readTaskDraft(unsafeHistory), undefined);
  assert.equal(
    readTaskDraft({
      ...changed,
      inputs: [
        {
          messageId: "message-1",
          text: "Business notes",
          values: { notes: "\\\\server\\private\\request.txt" },
        },
      ],
    }),
    undefined,
  );

  const malformedChild = {
    ...changed,
    completionAction: "cancel",
    parentExecutionId: undefined,
    parentExecutionVersion: undefined,
  };
  assert.equal(readTaskDraft(malformedChild), undefined);
});

test("stale tab writes cannot replace an immutable started execution", async () => {
  const {
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    markTaskDraftExecutionStarted,
    saveTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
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
  const pending = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  const started = markTaskDraftExecutionStarted(
    pending,
    pending.execution.id,
  );
  await saveTaskDraft(started, storage);
  const staleEdit = updateTaskDraft(confirmed, {
    serviceArea: "Cumilla",
  });

  await assert.rejects(
    () => saveTaskDraft(staleEdit, storage),
    /stale draft revision|concurrent draft update|stale editable draft/i,
  );
});

test("a stale editable tab cannot resurrect a cancelled draft", async () => {
  const {
    cancelTaskDraft,
    createTaskDraft,
    saveTaskDraft,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
  const draft = createTaskDraft({
    owner,
    action: "register-business",
    values: {
      businessName: "Rahman Electrical",
      contactName: "Rahman",
      serviceType: "Electrical services",
      serviceArea: "Laksam",
    },
  });
  const staleEdit = updateTaskDraft(
    updateTaskDraft(draft, { serviceArea: "Cumilla" }),
    { notes: "Stale tab edit." },
  );
  const cancelled = cancelTaskDraft(draft);
  await saveTaskDraft(cancelled, storage);

  await assert.rejects(
    () => saveTaskDraft(staleEdit, storage),
    /immutable execution state/,
  );
});

test("owner lock serializes stale and receipt writers without losing the receipt", async () => {
  const {
    activeTaskDraft,
    beginTaskDraftExecution,
    confirmTaskDraft,
    createTaskDraft,
    markTaskDraftExecutionStarted,
    saveTaskDraft,
    settleTaskDraftExecution,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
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
  const pending = beginTaskDraftExecution(
    confirmed,
    confirmed.confirmation.id,
  );
  await saveTaskDraft(pending, storage);
  const started = markTaskDraftExecutionStarted(
    pending,
    pending.execution.id,
  );
  const staleEdit = updateTaskDraft(confirmed, {
    taskTitle: "Stale edit",
  });
  const completed = settleTaskDraftExecution(
    started,
    started.execution.id,
    {
      status: "completed",
      receiptId: "receipt-atomic",
      version: '"5"',
    },
  );

  const results = await Promise.allSettled([
    saveTaskDraft(completed, storage, { executionCommit: true }),
    saveTaskDraft(staleEdit, storage),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
  const current = activeTaskDraft(owner, undefined, {}, storage);
  assert.equal(current.execution.receiptId, "receipt-atomic");
  assert.equal(current.state, "completed");
});

test("clear tombstones reject resurrection and expire with bounded retention", async () => {
  const {
    activeTaskDraft,
    cancelTaskDraft,
    clearTaskDraft,
    createTaskDraft,
    saveTaskDraft,
    taskDraftStoreKey,
    TASK_DRAFT_TOMBSTONE_LIMIT,
    updateTaskDraft,
  } = await import("../lib/task-draft.ts");
  const storage = createMemoryStorage();
  const draft = createTaskDraft({
    owner,
    action: "register-business",
    values: {
      businessName: "Rahman Electrical",
      contactName: "Rahman",
      serviceType: "Electrical services",
      serviceArea: "Laksam",
    },
  });
  const stale = updateTaskDraft(draft, { serviceArea: "Cumilla" });
  await saveTaskDraft(cancelTaskDraft(draft), storage);
  await clearTaskDraft(owner, draft.id, storage);

  await assert.rejects(
    () => saveTaskDraft(stale, storage),
    /cleared draft generation/,
  );
  assert.equal(activeTaskDraft(owner, undefined, {}, storage), undefined);

  const storeKey = taskDraftStoreKey(owner);
  const persisted = JSON.parse(storage.getItem(storeKey));
  persisted.tombstones[draft.id].expiresAt = new Date(0).toISOString();
  storage.setItem(storeKey, JSON.stringify(persisted));
  await saveTaskDraft(stale, storage);
  assert.equal(activeTaskDraft(owner, undefined, {}, storage).id, draft.id);

  for (let index = 0; index < TASK_DRAFT_TOMBSTONE_LIMIT + 8; index += 1) {
    const item = createTaskDraft({
      owner,
      action: "register-business",
      values: {
        businessName: `Shop ${index}`,
        contactName: "Rahman",
        serviceType: "Electrical services",
        serviceArea: "Laksam",
      },
    });
    await saveTaskDraft(item, storage);
    await clearTaskDraft(owner, item.id, storage);
  }
  const bounded = JSON.parse(storage.getItem(storeKey));
  assert.equal(
    Object.keys(bounded.tombstones).length,
    TASK_DRAFT_TOMBSTONE_LIMIT,
  );
});

