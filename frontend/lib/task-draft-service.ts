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
  return {
    path: platformPath(definition.path),
    method: definition.method,
    idempotencyKey: draft.execution.idempotencyKey,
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
  const started = saveTaskDraft(
    markTaskDraftExecutionStarted(draft, execution.id),
    effectiveStorage,
  );
  const stillCurrent = () => {
    const current = activeTaskDraft(
      draft.owner,
      draft.service,
      taskDraftScope(draft),
      effectiveStorage,
    );
    return (
      !effectiveStorage ||
      !current ||
      (current.id === started.id &&
        current.revision === started.revision &&
        current.execution?.id === started.execution?.id &&
        current.execution.dispatchStatus === "started")
    );
  };
  try {
    const response = await requester<Record<string, unknown>>(
      {
        ...taskDraftServiceRequest(started),
        ...(signal ? { signal } : {}),
      },
    );
    if (!stillCurrent()) {
      quarantineSettlement(effectiveStorage, started, response.data);
      return (
        activeTaskDraft(
          draft.owner,
          draft.service,
          taskDraftScope(draft),
          effectiveStorage,
        ) ?? started
      );
    }
    const status = statusText(response.data);
    const receipt = receiptId(response.data);
    const settled = settleTaskDraftExecution(
      started,
      execution.id,
      status === "completed" ||
        status === "succeeded" ||
        status === "success"
        ? receipt
          ? {
              status: "completed",
              receiptId: receipt,
              result: record(response.data) ? response.data : undefined,
            }
          : {
              status: "failed",
              error:
                "The service completed without a receipt identifier; no completion was claimed.",
            }
        : {
            status: "executing",
            ...(record(response.data) ? { result: response.data } : {}),
          },
    );
    return saveTaskDraft(settled, effectiveStorage);
  } catch (error) {
    if (!stillCurrent()) {
      quarantineSettlement(
        effectiveStorage,
        started,
        error instanceof Error ? { status: "error" } : undefined,
      );
      return (
        activeTaskDraft(
          draft.owner,
          draft.service,
          taskDraftScope(draft),
          effectiveStorage,
        ) ?? started
      );
    }
    const message =
      error instanceof ProductServiceError
        ? `${error.code}${error.status ? ` (${error.status})` : ""}${
            error.detail ? `: ${error.detail}` : ""
          }`
        : error instanceof Error
          ? error.message
          : "The service operation failed.";
    return saveTaskDraft(
      settleTaskDraftExecution(started, execution.id, {
        status: "failed",
        error: message,
      }),
      effectiveStorage,
    );
  }
};

