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
  });
  assert.throws(() => cancelTaskDraft(completed), /completed records/i);
  const amendment = createCompletedRecordChange(completed, "amend");
  assert.notEqual(amendment.id, completed.id);
  assert.equal(amendment.parentExecutionId, "execution-1");
  assert.equal(amendment.completionAction, "amend");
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
  saveTaskDraft(draft, storage);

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

