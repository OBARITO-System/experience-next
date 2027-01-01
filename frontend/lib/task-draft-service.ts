import {
  ProductServiceError,
  requestProductService,
  type ProductServiceRequestOptions,
} from "./product-service-client.ts";
import {
  activeTaskDraft,
  getTaskDraftDefinition,
  markTaskDraftExecutionStarted,
  saveTaskDraft,
  settleTaskDraftExecution,
  type TaskDraft,
  type TaskDraftStorage,
  taskDraftOwnerKey,
  taskDraftScope,
} from "./task-draft.ts";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const platformPath = (path: string) => {
  const prefix = "/api/platform/";
  if (!path.startsWith(prefix)) {
    throw new Error("The draft service path is invalid.");
  }
  return path.slice(prefix.length).split("/");
};

export const taskDraftServiceRequest = (
  draft: TaskDraft,
): ProductServiceRequestOptions => {
  if (!draft.execution || draft.state !== "executing") {
    throw new Error("The exact draft version is not executing.");
  }
  if (!draft.confirmation) {
    throw new Error("An exact confirmation is required before execution.");
  }
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) throw new Error("The draft action is unavailable.");
  if (
    draft.completionAction &&
    (!draft.parentExecutionId || !draft.parentExecutionVersion)
  ) {
    throw new Error(
      "Completed-record mutations require the parent execution and ETag.",
    );
  }
  if (
    !draft.completionAction &&
    (draft.parentExecutionId || draft.parentExecutionVersion)
  ) {
    throw new Error("The completed-record mutation action is missing.");
  }
  return {
    path: platformPath(definition.path),
    method: definition.method,
    idempotencyKey: draft.execution.idempotencyKey,
    ...(draft.parentExecutionVersion
      ? { expectedVersion: draft.parentExecutionVersion }
      : {}),
    body: {
      schemaVersion: 1,
      draftId: draft.id,
      operationId: draft.execution.id,
      operation: draft.execution.operation,
      service: draft.service,
      action: draft.intendedAction,
      draftRevision: draft.confirmation.draftRevision,
      confirmation: {
        id: draft.confirmation.id,
        fingerprint: draft.confirmation.fingerprint,
        recipient: draft.confirmation.recipient,
      },
      values: draft.values,
      sourceRefs: draft.sourceRefs,
      ...(draft.activeOrganizationId
        ? { organizationId: draft.activeOrganizationId }
        : {}),
      ...(draft.activeWorkspaceId
        ? { workspaceId: draft.activeWorkspaceId }
        : {}),
      ...(draft.parentExecutionId
        ? { parentExecutionId: draft.parentExecutionId }
        : {}),
      ...(draft.completionAction
        ? { completionAction: draft.completionAction }
        : {}),
    },
  };
};

const statusText = (value: unknown) => {
  if (!record(value)) return;
  for (const key of ["status", "state", "outcome"]) {
    if (typeof value[key] === "string") return value[key].toLowerCase();
  }
};

const receiptId = (value: unknown) => {
  if (!record(value)) return;
  for (const key of ["receiptId", "requestId", "submissionId", "taskId", "id"]) {
    if (typeof value[key] === "string") return value[key];
  }
};

type ServiceRequester = typeof requestProductService;

const failureStatus = (status: string | undefined) =>
  status !== undefined &&
  ["failed", "rejected", "cancelled", "denied", "expired", "error"].includes(
    status,
  );

const serviceSettlement = (
  draft: TaskDraft,
  executionId: string,
  response: {
    data: Record<string, unknown>;
    version?: string;
  },
) => {
  const status = statusText(response.data);
  const receipt = receiptId(response.data);
  if (failureStatus(status)) {
    const detail =
      typeof response.data.detail === "string"
        ? response.data.detail
        : typeof response.data.error === "string"
          ? response.data.error
          : `The service reported ${status}.`;
    return settleTaskDraftExecution(draft, executionId, {
      status: "failed",
      error: detail,
    });
  }
  return settleTaskDraftExecution(
    draft,
    executionId,
    status === "completed" ||
      status === "succeeded" ||
      status === "success"
      ? receipt
        ? {
            status: "completed",
            receiptId: receipt,
            result: response.data,
            ...(response.version ? { version: response.version } : {}),
          }
        : {
            status: "failed",
            error:
              "The service completed without a receipt identifier; no completion was claimed.",
          }
      : {
          status: "executing",
          result: response.data,
          ...(response.version ? { version: response.version } : {}),
        },
  );
};

const quarantineSettlement = (
  storage: TaskDraftStorage | undefined,
  draft: TaskDraft,
  result: unknown,
) => {
  if (!storage || !draft.execution) return;
  storage.setItem(
    `obarito:task-draft-settlement-audit:${taskDraftOwnerKey(draft.owner)}:${draft.execution.id}`,
    JSON.stringify({
      executionId: draft.execution.id,
      ignoredAt: new Date().toISOString(),
      reason: "Draft changed while the authoritative response was pending.",
      ...(record(result) && typeof result.status === "string"
        ? { status: result.status }
        : {}),
      ...(receiptId(result) ? { receiptId: receiptId(result) } : {}),
    }),
  );
};

const dispatchLockName = (draft: TaskDraft) =>
  `obarito-draft-dispatch:${taskDraftOwnerKey(draft.owner)}:${draft.execution!.id}`;
const processLocks = new Map<string, Promise<void>>();

const withDispatchLock = async <T,>(
  draft: TaskDraft,
  operation: () => T | Promise<T>,
) => {
  if (typeof window === "undefined") {
    const key = dispatchLockName(draft);
    const previous = processLocks.get(key) ?? Promise.resolve();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => gate);
    processLocks.set(key, queued);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (processLocks.get(key) === queued) processLocks.delete(key);
    }
  }
  const locks = navigator.locks;
  if (!locks) {
    throw new Error(
      "This browser cannot coordinate task dispatch safely across tabs.",
    );
  }
  return locks.request(dispatchLockName(draft), operation);
};

const requireDispatchLock = () => {
  if (typeof window !== "undefined" && !navigator.locks) {
    throw new Error(
      "This browser cannot coordinate task dispatch safely across tabs.",
    );
  }
};

const persistExecutionResult = (
  expected: TaskDraft,
  settled: TaskDraft,
  storage: TaskDraftStorage | undefined,
  auditResult: unknown,
) => {
  const expectedExecution = expected.execution;
  if (!expectedExecution) return expected;
  if (!storage) return settled;
  const current = activeTaskDraft(
    expected.owner,
    expected.service,
    taskDraftScope(expected),
    storage,
  );
  if (
    !current ||
    current.id !== expected.id ||
    current.revision !== expected.revision ||
    current.execution?.id !== expectedExecution.id ||
    current.execution?.dispatchStatus !== expectedExecution.dispatchStatus
  ) {
    quarantineSettlement(storage, expected, auditResult);
    return current ?? expected;
  }
  return saveTaskDraft(settled, storage, {
    activate: false,
    executionCommit: true,
  });
};

export const executeTaskDraftService = async (
  draft: TaskDraft,
  {
    storage,
    requester = requestProductService,
    signal,
  }: {
    storage?: TaskDraftStorage;
    requester?: ServiceRequester;
    signal?: AbortSignal;
  } = {},
) => {
  const execution = draft.execution;
  if (!execution || draft.state !== "executing") {
    throw new Error("The exact draft version is not executing.");
  }
  if (execution.dispatchStatus !== "pending") {
    return draft;
  }
  const effectiveStorage = (() => {
    if (storage || typeof window === "undefined") return storage;
    try {
      return window.localStorage;
    } catch {
      return;
    }
  })();
  return withDispatchLock(draft, async () => {
    const current = activeTaskDraft(
      draft.owner,
      draft.service,
      taskDraftScope(draft),
      effectiveStorage,
    );
    if (
      current &&
      (current.id !== draft.id ||
        current.revision !== draft.revision ||
        current.execution?.id !== draft.execution?.id ||
        current.execution?.dispatchStatus !== "pending")
    ) {
      return current;
    }
    const started = saveTaskDraft(
      markTaskDraftExecutionStarted(draft, execution.id),
      effectiveStorage,
      { executionCommit: true },
    );
    try {
      const response = await requester<Record<string, unknown>>({
        ...taskDraftServiceRequest(started),
        ...(signal ? { signal } : {}),
      });
      return persistExecutionResult(
        started,
        serviceSettlement(
          started,
          execution.id,
          response as {
            data: Record<string, unknown>;
            version?: string;
          },
        ),
        effectiveStorage,
        response.data,
      );
    } catch (error) {
      const message =
        error instanceof ProductServiceError
          ? `${error.code}${error.status ? ` (${error.status})` : ""}${
              error.detail ? `: ${error.detail}` : ""
            }`
          : error instanceof Error
            ? error.message
            : "The service operation failed.";
      return persistExecutionResult(
        started,
        settleTaskDraftExecution(started, execution.id, {
          status: "failed",
          error: message,
        }),
        effectiveStorage,
        { status: "error" },
      );
    }
  });
};

export const reconcileTaskDraftService = async (
  draft: TaskDraft,
  {
    storage,
    requester = requestProductService,
    signal,
  }: {
    storage?: TaskDraftStorage;
    requester?: ServiceRequester;
    signal?: AbortSignal;
  } = {},
) => {
  const execution = draft.execution;
  if (!execution || draft.state !== "executing") {
    throw new Error("There is no executing operation to reconcile.");
  }
  requireDispatchLock();
  const effectiveStorage = (() => {
    if (storage || typeof window === "undefined") return storage;
    try {
      return window.localStorage;
    } catch {
      return;
    }
  })();
  return withDispatchLock(draft, async () => {
    const current = activeTaskDraft(
      draft.owner,
      draft.service,
      taskDraftScope(draft),
      effectiveStorage,
    );
    if (
      current &&
      (current.id !== draft.id ||
        current.revision !== draft.revision ||
        current.execution?.id !== execution.id ||
        current.state !== "executing")
    ) {
      return current;
    }
    const owned = current ?? draft;
    try {
      const response = await requester<Record<string, unknown>>({
        ...taskDraftServiceRequest(owned),
        ...(signal ? { signal } : {}),
      });
      return persistExecutionResult(
        owned,
        serviceSettlement(
          owned,
          execution.id,
          response as {
            data: Record<string, unknown>;
            version?: string;
          },
        ),
        effectiveStorage,
        response.data,
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "The service status could not be reloaded.";
      return persistExecutionResult(
        owned,
        settleTaskDraftExecution(owned, execution.id, {
          status: "executing",
          result: { reconciliationError: message },
        }),
        effectiveStorage,
        { status: "error" },
      );
    }
  });
};

