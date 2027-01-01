export const TASK_DRAFT_SCHEMA_VERSION = 1 as const;
export const TASK_DRAFT_STORE_PREFIX = "obarito:task-drafts:v1:";

export type DraftService =
  | "business"
  | "government"
  | "trust"
  | "workspace";

export type DraftOwner = {
  kind: "guest" | "authenticated";
  id: string;
};

export type DraftState =
  | "collecting"
  | "clarification"
  | "ready"
  | "confirmation"
  | "executing"
  | "paused"
  | "completed"
  | "cancelled"
  | "failed";

export type DraftSourceRef = {
  id: string;
  kind: "conversation" | "document" | "file" | "record" | "url";
  title?: string;
  page?: number;
};

export type DraftSnapshot = {
  values: Record<string, string>;
  state: DraftState;
  missing: string[];
  uncertain: string[];
  confirmation?: TaskDraftConfirmation;
  execution?: TaskDraftExecution;
};

export type DraftHistoryEntry = {
  revision: number;
  reason: string;
  snapshot: DraftSnapshot;
};

export type TaskDraftConfirmation = {
  id: string;
  draftId: string;
  draftRevision: number;
  action: string;
  recipient: string;
  fingerprint: string;
  createdAt: string;
};

export type TaskDraftExecution = {
  id: string;
  operation: string;
  idempotencyKey: string;
  status: "executing" | "completed" | "failed";
  receiptId?: string;
  error?: string;
  result?: Record<string, unknown>;
};

export type TaskDraftInput = {
  messageId: string;
  text: string;
  values: Record<string, string>;
};

export type TaskDraftPermissions = {
  canEdit: boolean;
  canConfirm: boolean;
  canExecute: boolean;
};

export type TaskDraft = {
  schemaVersion: typeof TASK_DRAFT_SCHEMA_VERSION;
  id: string;
  owner: DraftOwner;
  activeOrganizationId?: string;
  activeWorkspaceId?: string;
  service: DraftService;
  intendedAction: string;
  values: Record<string, string>;
  missing: string[];
  uncertain: string[];
  sourceRefs: DraftSourceRef[];
  revision: number;
  state: DraftState;
  permissions: TaskDraftPermissions;
  confirmation?: TaskDraftConfirmation;
  execution?: TaskDraftExecution;
  pausedFrom?: Exclude<DraftState, "paused" | "completed" | "cancelled">;
  parentExecutionId?: string;
  completionAction?: "amend" | "cancel";
  inputs: TaskDraftInput[];
  history: DraftHistoryEntry[];
  updatedAt: string;
};

export type DraftFieldDefinition = {
  key: string;
  label: string;
  prompt: string;
  multiline?: boolean;
  required?: boolean;
};

export type TaskDraftDefinition = {
  service: DraftService;
  action: string;
  title: string;
  description: string;
  recipient: string;
  operation: string;
  path: string;
  method: "POST";
  fields: readonly DraftFieldDefinition[];
};

export const TASK_DRAFT_DEFINITIONS = {
  "register-business": {
    service: "business",
    action: "register-business",
    title: "Register a business",
    description:
      "Prepare a versioned business registration request for the authorized Business service.",
    recipient: "OBARITO Business",
    operation: "business.registration.request",
    path: "/api/platform/service-requests",
    method: "POST",
    fields: [
      {
        key: "businessName",
        label: "Business name",
        prompt: "What is the exact business or shop name?",
        required: true,
      },
      {
        key: "contactName",
        label: "Responsible person",
        prompt: "Who is the responsible person for this request?",
        required: true,
      },
      {
        key: "serviceType",
        label: "Service type",
        prompt: "What service will the business provide?",
        required: true,
      },
      {
        key: "serviceArea",
        label: "Service area",
        prompt: "Where will the business operate or serve customers?",
        required: true,
      },
      {
        key: "recipient",
        label: "Recipient",
        prompt: "Which authorized service should receive this request?",
        required: true,
      },
      {
        key: "notes",
        label: "Request details",
        prompt: "What should the reviewer know about this request?",
        multiline: true,
      },
    ],
  },
  "prepare-government-submission": {
    service: "government",
    action: "prepare-government-submission",
    title: "Prepare a government submission",
    description:
      "Prepare a reviewable submission without impersonating a government authority.",
    recipient: "Government service",
    operation: "government.submission.request",
    path: "/api/platform/government/submissions",
    method: "POST",
    fields: [
      {
        key: "submissionType",
        label: "Submission type",
        prompt: "What kind of submission is this?",
        required: true,
      },
      {
        key: "applicantReference",
        label: "Applicant reference",
        prompt: "What non-secret authorized applicant reference should identify this submission?",
        required: true,
      },
      {
        key: "summary",
        label: "Submission summary",
        prompt: "What is the concise purpose of the submission?",
        multiline: true,
        required: true,
      },
      {
        key: "evidenceReference",
        label: "Evidence reference",
        prompt: "Which stable evidence reference should accompany the submission?",
        required: true,
      },
      {
        key: "recipient",
        label: "Recipient authority",
        prompt: "Which authorized authority should receive this submission?",
        required: true,
      },
    ],
  },
  "contribute-trust": {
    service: "trust",
    action: "contribute-trust",
    title: "Contribute trust evidence",
    description:
      "Prepare a consented factual contribution for provider review and response.",
    recipient: "Trust review",
    operation: "trust.contribution.request",
    path: "/api/platform/trust/contributions",
    method: "POST",
    fields: [
      {
        key: "aspect",
        label: "Trust aspect",
        prompt: "Which trust aspect does this contribution address?",
        required: true,
      },
      {
        key: "statement",
        label: "Contribution",
        prompt: "What factual contribution should be reviewed?",
        multiline: true,
        required: true,
      },
      {
        key: "evidenceReference",
        label: "Evidence reference",
        prompt: "Which stable evidence reference supports this contribution?",
        required: true,
      },
      {
        key: "consentScope",
        label: "Consent scope",
        prompt: "What specifically may be reviewed and published?",
        required: true,
      },
      {
        key: "recipient",
        label: "Recipient",
        prompt: "Which trust reviewer should receive this contribution?",
        required: true,
      },
    ],
  },
  "create-workspace-task": {
    service: "workspace",
    action: "create-workspace-task",
    title: "Create a workspace task",
    description:
      "Prepare an exact task record in the active private workspace.",
    recipient: "Private Workspace",
    operation: "workspace.task.create",
    path: "/api/platform/tasks",
    method: "POST",
    fields: [
      {
        key: "taskTitle",
        label: "Task title",
        prompt: "What exact task should be created?",
        required: true,
      },
      {
        key: "taskDetails",
        label: "Task details",
        prompt: "What must be done?",
        multiline: true,
        required: true,
      },
      {
        key: "projectReference",
        label: "Project reference",
        prompt: "Which stable project reference should own this task?",
        required: true,
      },
      {
        key: "recipient",
        label: "Workspace",
        prompt: "Which authorized workspace should own this task?",
        required: true,
      },
    ],
  },
} as const satisfies Record<string, TaskDraftDefinition>;

export type TaskDraftAction = keyof typeof TASK_DRAFT_DEFINITIONS;

const definitions = TASK_DRAFT_DEFINITIONS as Record<
  string,
  TaskDraftDefinition
>;
const services = new Set<DraftService>([
  "business",
  "government",
  "trust",
  "workspace",
]);
const states = new Set<DraftState>([
  "collecting",
  "clarification",
  "ready",
  "confirmation",
  "executing",
  "paused",
  "completed",
  "cancelled",
  "failed",
]);
const sensitiveKey =
  /(?:password|passphrase|secret|token|otp|one[-_ ]?time|recovery|credential|card|cvv|pin|private[_-]?key)/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const boundedId = (value: unknown, maxLength = 160) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maxLength &&
  /^[A-Za-z0-9._:@-]+$/.test(value);

const boundedText = (value: unknown, maxLength = 8192) =>
  typeof value === "string" &&
  value.length <= maxLength &&
  !value.includes("\u0000");

const normalizeOwner = (owner: DraftOwner) => {
  if (
    (owner.kind !== "guest" && owner.kind !== "authenticated") ||
    !boundedId(owner.id)
  ) {
    throw new Error("The draft owner scope is invalid.");
  }
  return { ...owner };
};

const newId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

const hash = (value: string) => {
  let result = 2166136261;
  for (const character of value) {
    result ^= character.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(16).padStart(8, "0");
};

export const taskDraftOwnerKey = (owner: DraftOwner) =>
  `${owner.kind}:${owner.id}`;

export const taskDraftStoreKey = (owner: DraftOwner) =>
  `${TASK_DRAFT_STORE_PREFIX}${hash(taskDraftOwnerKey(owner))}`;

export const getTaskDraftDefinition = (action: string) =>
  definitions[action];

export const createTaskDraft = ({
  owner,
  action,
  values = {},
  activeOrganizationId,
  activeWorkspaceId,
  sourceRefs = [],
  id = newId(),
  now = new Date(),
}: {
  owner: DraftOwner;
  action: TaskDraftAction;
  values?: Record<string, string>;
  activeOrganizationId?: string;
  activeWorkspaceId?: string;
  sourceRefs?: DraftSourceRef[];
  id?: string;
  now?: Date;
}): TaskDraft => {
  const definition = getTaskDraftDefinition(action);
  if (!definition) throw new Error("The requested draft action is unavailable.");
  const initialValues = {
    recipient: definition.recipient,
    ...validateDraftValues(definition, values),
  };
  const draft: TaskDraft = {
    schemaVersion: TASK_DRAFT_SCHEMA_VERSION,
    id,
    owner: normalizeOwner(owner),
    ...(activeOrganizationId
      ? { activeOrganizationId }
      : {}),
    ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
    service: definition.service,
    intendedAction: definition.action,
    values: initialValues,
    missing: [],
    uncertain: [],
    sourceRefs: validateSourceRefs(sourceRefs),
    revision: 0,
    state: "collecting",
    permissions: {
      canEdit: true,
      canConfirm: true,
      canExecute: true,
    },
    inputs: [],
    history: [],
    updatedAt: now.toISOString(),
  };
  return refreshDraftState(draft);
};

const validateDraftValues = (
  definition: TaskDraftDefinition,
  values: Record<string, string>,
) => {
  const fields = new Set(definition.fields.map((field) => field.key));
  const valid: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!fields.has(key)) {
      throw new Error(`The field "${key}" is not supported by this draft.`);
    }
    if (sensitiveKey.test(key) || sensitiveKey.test(value)) {
      throw new Error("Credentials and recovery secrets cannot be stored in a draft.");
    }
    if (!boundedText(value)) {
      throw new Error(`The field "${key}" is invalid.`);
    }
    valid[key] = value.trim();
  }
  return valid;
};

const validateSourceRefs = (values: DraftSourceRef[]) =>
  values.map((source) => {
    if (
      !boundedId(source.id) ||
      !["conversation", "document", "file", "record", "url"].includes(source.kind) ||
      (source.title !== undefined && !boundedText(source.title, 512)) ||
      (source.page !== undefined &&
        (!Number.isInteger(source.page) || source.page < 1))
    ) {
      throw new Error("The draft source reference is invalid.");
    }
    return {
      id: source.id,
      kind: source.kind,
      ...(source.title?.trim() ? { title: source.title.trim() } : {}),
      ...(source.page !== undefined ? { page: source.page } : {}),
    };
  });

const requiredFields = (draft: TaskDraft) =>
  getTaskDraftDefinition(draft.intendedAction)?.fields.filter(
    (field) => field.required,
  ) ?? [];

const refreshDraftState = (draft: TaskDraft): TaskDraft => {
  if (
    draft.state === "executing" ||
    draft.state === "paused" ||
    draft.state === "completed" ||
    draft.state === "cancelled" ||
    draft.state === "failed" ||
    draft.state === "confirmation"
  ) {
    return draft;
  }
  const missing = requiredFields(draft)
    .filter((field) => !draft.values[field.key]?.trim())
    .map((field) => field.key);
  const nextState: DraftState =
    missing.length > 0 || draft.uncertain.length > 0
      ? draft.revision === 0 && missing.length === requiredFields(draft).length
        ? "collecting"
        : "clarification"
      : "ready";
  return { ...draft, missing, state: nextState };
};

const snapshot = (draft: TaskDraft): DraftSnapshot => ({
  values: { ...draft.values },
  state: draft.state,
  missing: [...draft.missing],
  uncertain: [...draft.uncertain],
  ...(draft.confirmation
    ? { confirmation: { ...draft.confirmation } }
    : {}),
  ...(draft.execution ? { execution: { ...draft.execution } } : {}),
});

const withRevision = (
  draft: TaskDraft,
  reason: string,
  patch: Partial<TaskDraft>,
  now = new Date(),
) => {
  const next: TaskDraft = {
    ...draft,
    ...patch,
    revision: draft.revision + 1,
    history: [
      ...draft.history,
      {
        revision: draft.revision,
        reason,
        snapshot: snapshot(draft),
      },
    ].slice(-24),
    updatedAt: now.toISOString(),
  };
  return refreshDraftState(next);
};

export const updateTaskDraft = (
  draft: TaskDraft,
  values: Record<string, string>,
  reason = "manual edit",
  now = new Date(),
) => {
  if (!draft.permissions.canEdit || draft.state === "completed" || draft.state === "cancelled") {
    throw new Error("This draft cannot be edited.");
  }
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) throw new Error("The draft action is unavailable.");
  const incoming = validateDraftValues(definition, values);
  const nextValues = { ...draft.values, ...incoming };
  const changedKeys = Object.keys(incoming).filter(
    (key) => nextValues[key] !== draft.values[key],
  );
  const uncertain = draft.uncertain.filter(
    (key) => !Object.prototype.hasOwnProperty.call(incoming, key),
  );
  if (changedKeys.length === 0 && uncertain.length === draft.uncertain.length) {
    return draft;
  }
  return withRevision(
    draft,
    reason,
    {
      values: nextValues,
      uncertain,
      state:
        draft.state === "confirmation" || draft.state === "failed"
          ? "clarification"
          : draft.state,
      confirmation: undefined,
      execution:
        draft.state === "failed" ? undefined : draft.execution,
    },
    now,
  );
};

export const addTaskDraftSources = (
  draft: TaskDraft,
  sources: DraftSourceRef[],
  now = new Date(),
) => {
  const additions = validateSourceRefs(sources);
  const seen = new Set(draft.sourceRefs.map((source) => source.id));
  const next = additions.filter((source) => !seen.has(source.id));
  if (next.length === 0) return draft;
  return withRevision(
    draft,
    "source reference added",
    {
      sourceRefs: [...draft.sourceRefs, ...next],
      confirmation: undefined,
    },
    now,
  );
};

const cleanPhrase = (value: string) =>
  value
    .replace(/[,.!?;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

const fieldFromLabel = (definition: TaskDraftDefinition, text: string) => {
  for (const field of definition.fields) {
    const labels = [
      field.key.replace(/([a-z])([A-Z])/g, "$1 $2"),
      field.label,
    ].join("|");
    const match = text.match(
      new RegExp(`(?:^|[,.!?;]\\s*|\\b)(?:${labels})\\s*(?:is|to|:|=)\\s*(.+?)(?=(?:[,;.]\\s+[A-Za-z][A-Za-z ]{1,30}\\s*(?:is|to|:|=))|$)`, "i"),
    );
    if (match?.[1]) return [field.key, cleanPhrase(match[1])] as const;
  }
};

const extractionPatterns = (
  definition: TaskDraftDefinition,
  text: string,
): Record<string, string> => {
  const values: Record<string, string> = {};
  for (const field of definition.fields) {
    const labeled = fieldFromLabel(
      {
        ...definition,
        fields: [field],
      },
      text,
    );
    if (labeled) values[labeled[0]] = labeled[1];
  }

  if (definition.service === "business") {
    const registration = text.match(
      /(?:register|open|create)\s+(.+?)\s+(?:shop|business)\s+(?:in|for)\s+(.+?)(?=[.!?]|$)/i,
    );
    const inArea = text.match(/\bin\s+([A-Za-z][A-Za-z .'-]{1,80})(?=[,.!?;]|$)/i);
    const electrical = /\b(?:electrical|electrician|electric)\b/i.test(text);
    const responsible = text.match(
      /(?:responsible person|contact|owner)(?:\s+is|\s*:)\s*([A-Za-z][A-Za-z .'-]{1,80})(?=[,.!?;]|$)/i,
    );
    if (registration) {
      const prefix = cleanPhrase(registration[1]);
      values.businessName ??=
        `${prefix} ${/shop/i.test(text) ? "shop" : "business"}`;
      values.contactName ??= prefix.split(/\s+/)[0] ?? prefix;
      values.serviceArea ??= cleanPhrase(registration[2]);
      values.serviceType ??= electrical ? "Electrical services" : "Local services";
    } else if (inArea) {
      values.serviceArea ??= cleanPhrase(inArea[1]);
    }
    if (responsible?.[1]) values.contactName = cleanPhrase(responsible[1]);
    const electricalOnly = text.match(
      /(?:service|business type)(?:\s+is|\s*:)\s*([^,.!?;]+)/i,
    );
    if (electricalOnly?.[1]) values.serviceType = cleanPhrase(electricalOnly[1]);
    else if (electrical) values.serviceType ??= "Electrical services";
  }

  if (definition.service === "workspace") {
    const create = text.match(
      /(?:create|add|track)(?: a)? task(?: called| titled)?\s+["“]?(.+?)["”]?(?:\s+in\s+(.+?))?(?=[.!?]|$)/i,
    );
    if (create?.[1]) values.taskTitle = cleanPhrase(create[1]);
    if (create?.[2]) values.projectReference = cleanPhrase(create[2]);
  }

  if (definition.service === "government") {
    const type = text.match(
      /(?:prepare|start|submit)\s+(?:a|an)\s+(.+?)\s+(?:submission|application)(?=[,.!?]|$)/i,
    );
    if (type?.[1]) values.submissionType = cleanPhrase(type[1]);
  }

  if (definition.service === "trust") {
    const aspect = text.match(
      /(?:trust|review)\s+(?:for|of|on)\s+([^,.!?;]+)/i,
    );
    if (aspect?.[1]) values.aspect = cleanPhrase(aspect[1]);
  }

  return Object.fromEntries(
    Object.entries(values).filter(([key]) => !sensitiveKey.test(key)),
  );
};

const isCorrection = (text: string) =>
  /\b(?:actually|instead|correct|change|update|revise|no,?)\b/i.test(text);

export const applyTaskDraftInput = (
  draft: TaskDraft,
  text: string,
  messageId = newId(),
  now = new Date(),
) => {
  if (sensitiveKey.test(text)) {
    throw new Error(
      "Credentials, OTP codes, recovery secrets, and authentication material are never collected in drafts.",
    );
  }
  if (!text.trim() || text.length > 20_000) {
    throw new Error("The draft instruction is empty or too long.");
  }
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) throw new Error("The draft action is unavailable.");

  const existingInput = draft.inputs.find((input) => input.messageId === messageId);
  if (existingInput?.text === text) return draft;

  let working = draft;
  if (existingInput) {
    const removable: Record<string, string> = {};
    for (const [key, value] of Object.entries(existingInput.values)) {
      if (working.values[key] === value) removable[key] = value;
    }
    if (Object.keys(removable).length > 0) {
      const values = { ...working.values };
      for (const key of Object.keys(removable)) delete values[key];
      working = withRevision(
        working,
        "user message edited",
        { values },
        now,
      );
    }
  }

  const incoming = extractionPatterns(definition, text);
  const uncertain = new Set(working.uncertain);
  const accepted: Record<string, string> = {};
  const explicit = isCorrection(text);
  for (const [key, value] of Object.entries(incoming)) {
    const current = working.values[key];
    if (current && current !== value && !explicit) {
      uncertain.add(key);
      continue;
    }
    accepted[key] = value;
    uncertain.delete(key);
  }

  const inputs = [
    ...working.inputs.filter((input) => input.messageId !== messageId),
    { messageId, text, values: accepted },
  ].slice(-32);
  let next = withRevision(
    working,
    existingInput ? "user message edited" : "conversation input",
    {
      values: { ...working.values, ...accepted },
      uncertain: [...uncertain],
      inputs,
      confirmation: undefined,
    },
    now,
  );
  next = refreshDraftState(next);
  return next;
};

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (!isRecord(value)) return JSON.stringify(value);
  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`)
    .join(",")}}`;
};

export const taskDraftFingerprint = (draft: TaskDraft) =>
  hash(
    stableStringify({
      action: draft.intendedAction,
      owner: taskDraftOwnerKey(draft.owner),
      organization: draft.activeOrganizationId ?? null,
      workspace: draft.activeWorkspaceId ?? null,
      values: draft.values,
      sourceRefs: draft.sourceRefs,
    }),
  );

export const confirmTaskDraft = (draft: TaskDraft, now = new Date()) => {
  if (!draft.permissions.canConfirm) {
    throw new Error("This account cannot confirm the draft.");
  }
  const ready = refreshDraftState(draft);
  if (ready.state !== "ready") {
    throw new Error(nextTaskDraftQuestion(ready));
  }
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) throw new Error("The draft action is unavailable.");
  const confirmedRevision = draft.revision + 1;
  return withRevision(
    ready,
    "exact confirmation",
    {
      state: "confirmation",
      confirmation: {
        id: newId(),
        draftId: draft.id,
        draftRevision: confirmedRevision,
        action: definition.action,
        recipient: draft.values.recipient ?? definition.recipient,
        fingerprint: taskDraftFingerprint(draft),
        createdAt: now.toISOString(),
      },
    },
    now,
  );
};

const confirmationIsCurrent = (draft: TaskDraft, confirmationId: string) =>
  draft.state === "confirmation" &&
  draft.confirmation?.id === confirmationId &&
  draft.confirmation.draftRevision === draft.revision &&
  draft.confirmation.fingerprint === taskDraftFingerprint(draft);

export const beginTaskDraftExecution = (
  draft: TaskDraft,
  confirmationId: string,
  now = new Date(),
) => {
  if (!confirmationIsCurrent(draft, confirmationId)) {
    throw new Error(
      "This confirmation is stale. Review the latest values and confirm the exact version again.",
    );
  }
  if (!draft.permissions.canExecute) {
    throw new Error("This account cannot execute the confirmed request.");
  }
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) throw new Error("The draft action is unavailable.");
  const operationId = `${draft.id}:${draft.revision}:${definition.operation}`;
  return withRevision(
    draft,
    "authorized execution",
    {
      state: "executing",
      execution: {
        id: operationId,
        operation: definition.operation,
        idempotencyKey: `obarito-${hash(operationId)}`,
        status: "executing",
      },
      permissions: {
        ...draft.permissions,
        canEdit: false,
        canConfirm: false,
        canExecute: false,
      },
    },
    now,
  );
};

export const settleTaskDraftExecution = (
  draft: TaskDraft,
  executionId: string,
  result:
    | { status: "completed"; receiptId: string; result?: Record<string, unknown> }
    | { status: "failed"; error: string }
    | { status: "executing"; result?: Record<string, unknown> },
  now = new Date(),
) => {
  if (draft.execution?.id !== executionId) {
    throw new Error("The execution result does not match this draft.");
  }
  const status =
    result.status === "completed"
      ? "completed"
      : result.status === "failed"
        ? "failed"
        : "executing";
  return withRevision(
    draft,
    `execution ${status}`,
    {
      state: status,
      execution: {
        ...draft.execution,
        status,
        ...(result.status === "completed"
          ? { receiptId: result.receiptId, result: result.result }
          : {}),
        ...(result.status === "failed" ? { error: result.error } : {}),
        ...(result.status === "executing" && result.result
          ? { result: result.result }
          : {}),
      },
    },
    now,
  );
};

export const pauseTaskDraft = (draft: TaskDraft, now = new Date()) => {
  if (
    draft.state === "paused" ||
    draft.state === "completed" ||
    draft.state === "cancelled"
  ) {
    return draft;
  }
  return withRevision(
    draft,
    "paused",
    {
      state: "paused",
      pausedFrom: draft.state,
    },
    now,
  );
};

export const resumeTaskDraft = (draft: TaskDraft, now = new Date()) => {
  if (draft.state !== "paused" || !draft.pausedFrom) return draft;
  return withRevision(
    draft,
    "resumed",
    {
      state: draft.pausedFrom,
      pausedFrom: undefined,
    },
    now,
  );
};

export const cancelTaskDraft = (draft: TaskDraft, now = new Date()) => {
  if (draft.state === "completed") {
    throw new Error(
      "Completed records require an explicit amendment or cancellation request.",
    );
  }
  if (draft.state === "cancelled") return draft;
  return withRevision(
    draft,
    "cancelled",
    {
      state: "cancelled",
      permissions: { canEdit: false, canConfirm: false, canExecute: false },
    },
    now,
  );
};

export const undoTaskDraft = (draft: TaskDraft, now = new Date()) => {
  const previous = draft.history.at(-1);
  if (!previous) return draft;
  if (!draft.permissions.canEdit) {
    throw new Error("The current draft revision cannot be changed.");
  }
  return {
    ...draft,
    ...previous.snapshot,
    revision: draft.revision + 1,
    history: draft.history.slice(0, -1),
    updatedAt: now.toISOString(),
  };
};

export const createCompletedRecordChange = (
  draft: TaskDraft,
  action: "amend" | "cancel",
  now = new Date(),
) => {
  if (
    draft.state !== "completed" ||
    !draft.execution?.receiptId ||
    !draft.execution.id
  ) {
    throw new Error("A completed record receipt is required.");
  }
  const next = createTaskDraft({
    owner: draft.owner,
    action: draft.intendedAction as TaskDraftAction,
    values: draft.values,
    ...(draft.activeOrganizationId
      ? { activeOrganizationId: draft.activeOrganizationId }
      : {}),
    ...(draft.activeWorkspaceId
      ? { activeWorkspaceId: draft.activeWorkspaceId }
      : {}),
    sourceRefs: draft.sourceRefs,
    now,
  });
  return {
    ...refreshDraftState(next),
    parentExecutionId: draft.execution.id,
    completionAction: action,
  };
};

export const nextTaskDraftQuestion = (draft: TaskDraft) => {
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) return "This draft action is unavailable.";
  const uncertain = draft.uncertain[0];
  if (uncertain) {
    const field = definition.fields.find((candidate) => candidate.key === uncertain);
    return `You provided more than one value for ${field?.label.toLowerCase() ?? uncertain}. Say "change ... to ..." with the exact value you want.`;
  }
  const missing = draft.missing[0];
  if (missing) {
    return (
      definition.fields.find((candidate) => candidate.key === missing)?.prompt ??
      `What is ${missing}?`
    );
  }
  return `Review version ${draft.revision}: confirm the exact action, recipient, and values before submission.`;
};

export const taskDraftReadback = (draft: TaskDraft) => {
  const definition = getTaskDraftDefinition(draft.intendedAction);
  const fields = definition?.fields ?? [];
  const values = fields
    .filter((field) => draft.values[field.key]?.trim())
    .map(
      (field) =>
        `- ${field.label}: ${draft.values[field.key].trim()}`,
    );
  return [
    `### ${definition?.title ?? "Service request"} · version ${draft.revision}`,
    ...values,
    `- State: ${draft.state}`,
  ].join("\n");
};

const compareOwner = (left: DraftOwner, right: DraftOwner) =>
  left.kind === right.kind && left.id === right.id;

const readStringRecord = (value: unknown) => {
  if (!isRecord(value)) return;
  const result: Record<string, string> = {};
  for (const [key, child] of Object.entries(value)) {
    if (!boundedText(child, 8192)) return;
    result[key] = child;
  }
  return result;
};

export const readTaskDraft = (
  value: unknown,
  expectedOwner?: DraftOwner,
): TaskDraft | undefined => {
  if (!isRecord(value)) return;
  const allowed = new Set([
    "schemaVersion",
    "id",
    "owner",
    "activeOrganizationId",
    "activeWorkspaceId",
    "service",
    "intendedAction",
    "values",
    "missing",
    "uncertain",
    "sourceRefs",
    "revision",
    "state",
    "permissions",
    "confirmation",
    "execution",
    "pausedFrom",
    "parentExecutionId",
    "completionAction",
    "inputs",
    "history",
    "updatedAt",
  ]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return;
  if (
    value.schemaVersion !== TASK_DRAFT_SCHEMA_VERSION ||
    !boundedId(value.id) ||
    !isRecord(value.owner) ||
    (value.owner.kind !== "guest" && value.owner.kind !== "authenticated") ||
    !boundedId(value.owner.id) ||
    !services.has(value.service as DraftService) ||
    typeof value.intendedAction !== "string" ||
    !definitions[value.intendedAction] ||
    !Number.isInteger(value.revision) ||
    (value.revision as number) < 0 ||
    typeof value.state !== "string" ||
    !states.has(value.state as DraftState) ||
    !Array.isArray(value.missing) ||
    !Array.isArray(value.uncertain) ||
    !value.missing.every((item) => typeof item === "string") ||
    !value.uncertain.every((item) => typeof item === "string") ||
    !Array.isArray(value.sourceRefs) ||
    !isRecord(value.permissions) ||
    typeof value.permissions.canEdit !== "boolean" ||
    typeof value.permissions.canConfirm !== "boolean" ||
    typeof value.permissions.canExecute !== "boolean" ||
    !Array.isArray(value.inputs) ||
    !Array.isArray(value.history) ||
    typeof value.updatedAt !== "string"
  ) {
    return;
  }
  const owner: DraftOwner = {
    kind: value.owner.kind,
    id: value.owner.id,
  };
  if (expectedOwner && !compareOwner(owner, expectedOwner)) return;
  const values = readStringRecord(value.values);
  if (!values) return;
  try {
    validateDraftValues(definitions[value.intendedAction], values);
  } catch {
    return;
  }
  const sourceRefs: DraftSourceRef[] = [];
  for (const source of value.sourceRefs) {
    if (
      !isRecord(source) ||
      !boundedId(source.id) ||
      !["conversation", "document", "file", "record", "url"].includes(
        source.kind as string,
      ) ||
      (source.title !== undefined && typeof source.title !== "string") ||
      (source.page !== undefined && !Number.isInteger(source.page))
    ) {
      return;
    }
    sourceRefs.push({
      id: source.id,
      kind: source.kind as DraftSourceRef["kind"],
      ...(typeof source.title === "string" ? { title: source.title } : {}),
      ...(typeof source.page === "number" ? { page: source.page } : {}),
    });
  }
  const inputs: TaskDraftInput[] = [];
  for (const input of value.inputs) {
    if (
      !isRecord(input) ||
      !boundedId(input.messageId) ||
      typeof input.text !== "string" ||
      !readStringRecord(input.values)
    ) {
      return;
    }
    inputs.push({
      messageId: input.messageId,
      text: input.text,
      values: readStringRecord(input.values)!,
    });
  }
  const history: DraftHistoryEntry[] = [];
  for (const entry of value.history) {
    if (
      !isRecord(entry) ||
      !Number.isInteger(entry.revision) ||
      typeof entry.reason !== "string" ||
      !isRecord(entry.snapshot)
    ) {
      return;
    }
    const historyValues = readStringRecord(entry.snapshot.values);
    if (
      !historyValues ||
      !states.has(entry.snapshot.state as DraftState) ||
      !Array.isArray(entry.snapshot.missing) ||
      !Array.isArray(entry.snapshot.uncertain)
    ) {
      return;
    }
    const historySnapshot: DraftSnapshot = {
      values: historyValues,
      state: entry.snapshot.state as DraftState,
      missing: entry.snapshot.missing as string[],
      uncertain: entry.snapshot.uncertain as string[],
    };
    history.push({
      revision: entry.revision as number,
      reason: entry.reason,
      snapshot: historySnapshot,
    });
  }
  let confirmation: TaskDraftConfirmation | undefined;
  if (value.confirmation !== undefined) {
    const candidate = value.confirmation;
    if (
      !isRecord(candidate) ||
      !boundedId(candidate.id) ||
      !boundedId(candidate.draftId) ||
      !Number.isInteger(candidate.draftRevision) ||
      typeof candidate.action !== "string" ||
      typeof candidate.recipient !== "string" ||
      typeof candidate.fingerprint !== "string" ||
      typeof candidate.createdAt !== "string"
    ) {
      return;
    }
    confirmation = {
      id: candidate.id,
      draftId: candidate.draftId,
      draftRevision: candidate.draftRevision as number,
      action: candidate.action,
      recipient: candidate.recipient,
      fingerprint: candidate.fingerprint,
      createdAt: candidate.createdAt,
    };
  }
  let execution: TaskDraftExecution | undefined;
  if (value.execution !== undefined) {
    const candidate = value.execution;
    if (
      !isRecord(candidate) ||
      typeof candidate.id !== "string" ||
      typeof candidate.operation !== "string" ||
      typeof candidate.idempotencyKey !== "string" ||
      !["executing", "completed", "failed"].includes(candidate.status as string)
    ) {
      return;
    }
    execution = {
      id: candidate.id,
      operation: candidate.operation,
      idempotencyKey: candidate.idempotencyKey,
      status: candidate.status as TaskDraftExecution["status"],
      ...(typeof candidate.receiptId === "string"
        ? { receiptId: candidate.receiptId }
        : {}),
      ...(typeof candidate.error === "string" ? { error: candidate.error } : {}),
      ...(isRecord(candidate.result)
        ? { result: candidate.result as Record<string, unknown> }
        : {}),
    };
  }
  return {
    schemaVersion: TASK_DRAFT_SCHEMA_VERSION,
    id: value.id,
    owner,
    ...(boundedId(value.activeOrganizationId)
      ? { activeOrganizationId: value.activeOrganizationId }
      : {}),
    ...(boundedId(value.activeWorkspaceId)
      ? { activeWorkspaceId: value.activeWorkspaceId }
      : {}),
    service: value.service as DraftService,
    intendedAction: value.intendedAction,
    values,
    missing: value.missing as string[],
    uncertain: value.uncertain as string[],
    sourceRefs,
    revision: value.revision as number,
    state: value.state as DraftState,
    permissions: {
      canEdit: value.permissions.canEdit,
      canConfirm: value.permissions.canConfirm,
      canExecute: value.permissions.canExecute,
    },
    ...(confirmation ? { confirmation } : {}),
    ...(execution ? { execution } : {}),
    ...(typeof value.pausedFrom === "string" &&
    states.has(value.pausedFrom as DraftState)
      ? {
          pausedFrom: value.pausedFrom as TaskDraft["pausedFrom"],
        }
      : {}),
    ...(typeof value.parentExecutionId === "string"
      ? { parentExecutionId: value.parentExecutionId }
      : {}),
    ...(value.completionAction === "amend" || value.completionAction === "cancel"
      ? { completionAction: value.completionAction }
      : {}),
    inputs,
    history,
    updatedAt: value.updatedAt,
  };
};

export type TaskDraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type TaskDraftIndex = {
  activeId?: string;
  drafts: TaskDraft[];
};

const readDraftIndex = (
  owner: DraftOwner,
  storage?: TaskDraftStorage,
): TaskDraftIndex => {
  if (!storage) return { drafts: [] };
  const raw = storage.getItem(taskDraftStoreKey(owner));
  if (!raw) return { drafts: [] };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      !isRecord(parsed) ||
      !Array.isArray(parsed.drafts) ||
      (parsed.activeId !== undefined && typeof parsed.activeId !== "string")
    ) {
      storage.removeItem(taskDraftStoreKey(owner));
      return { drafts: [] };
    }
    const drafts = parsed.drafts.flatMap((draft) => {
      const valid = readTaskDraft(draft, owner);
      return valid ? [valid] : [];
    });
    return {
      ...(typeof parsed.activeId === "string"
        ? { activeId: parsed.activeId }
        : {}),
      drafts,
    };
  } catch {
    storage.removeItem(taskDraftStoreKey(owner));
    return { drafts: [] };
  }
};

const browserStorage = () =>
  typeof window === "undefined" ? undefined : window.localStorage;

export const listTaskDrafts = (
  owner: DraftOwner,
  storage: TaskDraftStorage | undefined = browserStorage(),
) => readDraftIndex(owner, storage).drafts;

export const activeTaskDraft = (
  owner: DraftOwner,
  service?: DraftService,
  storage: TaskDraftStorage | undefined = browserStorage(),
) => {
  const index = readDraftIndex(owner, storage);
  const byId = index.drafts.find((draft) => draft.id === index.activeId);
  if (byId && (!service || byId.service === service)) return byId;
  return [...index.drafts]
    .reverse()
    .find((draft) => !service || draft.service === service);
};

export const saveTaskDraft = (
  draft: TaskDraft,
  storage: TaskDraftStorage | undefined = browserStorage(),
) => {
  if (!storage) return draft;
  const valid = readTaskDraft(draft, draft.owner);
  if (!valid) throw new Error("The draft cannot be persisted safely.");
  const index = readDraftIndex(draft.owner, storage);
  const drafts = index.drafts.filter(
    (candidate) => candidate.id !== valid.id,
  );
  storage.setItem(
    taskDraftStoreKey(draft.owner),
    JSON.stringify({
      activeId: valid.id,
      drafts: [...drafts, valid].slice(-20),
    }),
  );
  return valid;
};

export const clearTaskDraft = (
  owner: DraftOwner,
  draftId: string,
  storage: TaskDraftStorage | undefined = browserStorage(),
) => {
  if (!storage) return;
  const index = readDraftIndex(owner, storage);
  storage.setItem(
    taskDraftStoreKey(owner),
    JSON.stringify({
      ...(index.activeId !== draftId ? { activeId: index.activeId } : {}),
      drafts: index.drafts.filter((draft) => draft.id !== draftId),
    }),
  );
};

const detectDraftAction = (text: string): TaskDraftAction | undefined => {
  if (
    /\b(?:register|open|create)\b.*\b(?:business|shop|service)\b/i.test(text)
  ) {
    return "register-business";
  }
  if (
    /\b(?:government|authority|submission|application|appeal)\b/i.test(text) &&
    /\b(?:prepare|submit|start|open|create|appeal)\b/i.test(text)
  ) {
    return "prepare-government-submission";
  }
  if (
    /\b(?:trust|contribution|dispute|withdraw)\b/i.test(text) &&
    /\b(?:contribute|submit|report|correct|withdraw)\b/i.test(text)
  ) {
    return "contribute-trust";
  }
  if (/\b(?:create|add|track)\b.*\btask\b/i.test(text)) {
    return "create-workspace-task";
  }
};

export type ConversationDraftResult = {
  handled: boolean;
  message: string;
  draft?: TaskDraft;
  execute?: boolean;
};

export const processConversationDraftInput = (
  text: string,
  owner: DraftOwner,
  messageId = newId(),
  storage: TaskDraftStorage | undefined = browserStorage(),
): ConversationDraftResult => {
  let draft = activeTaskDraft(owner, undefined, storage);
  const lower = text.trim().toLowerCase();
  const action = detectDraftAction(text);

  if (!draft && !action) return { handled: false, message: "" };
  if (action && (!draft || draft.state === "completed" || draft.state === "cancelled")) {
    draft = createTaskDraft({ owner, action });
  }

  if (!draft) return { handled: false, message: "" };

  if (lower === "undo") {
    draft = undoTaskDraft(draft);
  } else if (lower === "pause" || lower === "pause this request") {
    draft = pauseTaskDraft(draft);
  } else if (lower === "resume" || lower === "continue this request") {
    draft = resumeTaskDraft(draft);
  } else if (lower === "cancel" || lower === "cancel this request") {
    draft = cancelTaskDraft(draft);
  } else if (
    lower === "read back" ||
    lower === "show the draft" ||
    lower === "what have you collected"
  ) {
    return {
      handled: true,
      message: `${taskDraftReadback(draft)}\n\nOpen the manual interface at \`/${draft.service}\` to edit the same draft.`,
      draft,
    };
  } else if (
    lower === "confirm" ||
    lower === "confirm version" ||
    lower === "confirm the exact version"
  ) {
    draft = confirmTaskDraft(draft);
  } else if (
    lower === "submit" ||
    lower === "submit confirmed version" ||
    lower === "send confirmed version"
  ) {
    if (!draft.confirmation) {
      throw new Error("Confirm the exact version before submission.");
    }
    draft = beginTaskDraftExecution(draft, draft.confirmation.id);
  } else {
    draft = applyTaskDraftInput(draft, text, messageId);
  }
  saveTaskDraft(draft, storage);
  const message =
    draft.state === "ready"
      ? `${taskDraftReadback(draft)}\n\nReply "confirm" after reviewing this exact version.`
      : draft.state === "confirmation"
        ? `${taskDraftReadback(draft)}\n\nConfirmed version ${draft.revision}. Reply "submit confirmed version" to authorize the service operation.`
        : draft.state === "executing"
          ? `Submission ${draft.execution?.id} is executing through the authoritative service. No receipt is claimed until the service returns one.`
          : `${taskDraftReadback(draft)}\n\n${nextTaskDraftQuestion(draft)}`;
  return {
    handled: true,
    message,
    draft,
    ...(draft.state === "executing" ? { execute: true } : {}),
  };
};

