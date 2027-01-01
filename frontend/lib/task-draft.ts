import { withTaskDraftLock } from "./task-draft-lock.ts";

export const TASK_DRAFT_SCHEMA_VERSION = 1 as const;
export const TASK_DRAFT_STORE_PREFIX = "obarito:task-drafts:v1:";
export const TASK_DRAFT_TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const TASK_DRAFT_TOMBSTONE_LIMIT = 64;

export type DraftService = "business" | "government" | "trust" | "workspace";

export type DraftOwner = {
  kind: "guest" | "authenticated";
  id: string;
};

export type TaskDraftScope = {
  activeOrganizationId?: string;
  activeWorkspaceId?: string;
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
  startPage?: number;
  endPage?: number;
  fileId?: string;
  sourceId?: string;
  accountId?: string;
  workspaceId?: string;
  version?: number;
  etag?: string;
};

export type DraftSnapshot = {
  values: Record<string, string>;
  state: DraftState;
  missing: string[];
  uncertain: string[];
  sourceRefs?: DraftSourceRef[];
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
  dispatchStatus: "pending" | "started" | "settled";
  receiptId?: string;
  version?: string;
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
  parentExecutionVersion?: string;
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
        prompt:
          "What non-secret authorized applicant reference should identify this submission?",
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
        prompt:
          "Which stable evidence reference should accompany the submission?",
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
const privatePath =
  /(?:[A-Za-z]:[\\/]|\\\\|\/Users\/|\/home\/|file:\/\/|[\\/](?:private|secrets?)[\\/])/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const boundedId = (value: unknown, maxLength = 160): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maxLength &&
  /^[A-Za-z0-9._:@-]+$/.test(value);

const boundedText = (value: unknown, maxLength = 8192): value is string =>
  typeof value === "string" &&
  value.length <= maxLength &&
  !value.includes("\u0000");
const positiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1;
const sourceRefMatchesScope = (
  source: DraftSourceRef,
  owner: DraftOwner,
  activeWorkspaceId: string | undefined,
) =>
  source.workspaceId === undefined ||
  (owner.kind === "authenticated" &&
    owner.id === source.accountId &&
    activeWorkspaceId === source.workspaceId);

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
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure draft identifiers are unavailable.");
  }
  return globalThis.crypto.randomUUID();
};

export const taskDraftOwnerKey = (owner: DraftOwner) =>
  encodeURIComponent(JSON.stringify([owner.kind, owner.id]));

export const taskDraftStoreKey = (owner: DraftOwner) =>
  `${TASK_DRAFT_STORE_PREFIX}${taskDraftOwnerKey(owner)}`;

export const taskDraftScope = (
  draft: Pick<TaskDraft, "activeOrganizationId" | "activeWorkspaceId">,
) => ({
  ...(draft.activeOrganizationId
    ? { activeOrganizationId: draft.activeOrganizationId }
    : {}),
  ...(draft.activeWorkspaceId
    ? { activeWorkspaceId: draft.activeWorkspaceId }
    : {}),
});

export const taskDraftScopeKey = (scope: TaskDraftScope = {}) =>
  encodeURIComponent(
    JSON.stringify([
      scope.activeOrganizationId ?? null,
      scope.activeWorkspaceId ?? null,
    ]),
  );

export const getTaskDraftDefinition = (action: string) => definitions[action];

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
  if (!definition)
    throw new Error("The requested draft action is unavailable.");
  const normalizedOwner = normalizeOwner(owner);
  if (
    (activeOrganizationId !== undefined && !boundedId(activeOrganizationId)) ||
    (activeWorkspaceId !== undefined && !boundedId(activeWorkspaceId))
  ) {
    throw new Error("The draft scope is invalid.");
  }
  const initialValues = {
    recipient: definition.recipient,
    ...validateDraftValues(definition, values),
  };
  const validatedSourceRefs = validateSourceRefs(sourceRefs);
  if (
    !validatedSourceRefs.every((source) =>
      sourceRefMatchesScope(source, normalizedOwner, activeWorkspaceId),
    )
  ) {
    throw new Error(
      "The source reference does not match the active authenticated workspace.",
    );
  }
  const draft: TaskDraft = {
    schemaVersion: TASK_DRAFT_SCHEMA_VERSION,
    id,
    owner: normalizedOwner,
    ...(activeOrganizationId ? { activeOrganizationId } : {}),
    ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
    service: definition.service,
    intendedAction: definition.action,
    values: initialValues,
    missing: [],
    uncertain: [],
    sourceRefs: validatedSourceRefs,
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
    if (
      sensitiveKey.test(key) ||
      sensitiveKey.test(value) ||
      privatePath.test(value)
    ) {
      throw new Error(
        "Credentials and recovery secrets cannot be stored in a draft.",
      );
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
    const catalogFields = [
      source.fileId,
      source.sourceId,
      source.accountId,
      source.workspaceId,
      source.version,
      source.etag,
    ];
    const hasCatalogFields = catalogFields.some((value) => value !== undefined);
    if (
      !boundedId(source.id) ||
      !["conversation", "document", "file", "record", "url"].includes(
        source.kind,
      ) ||
      (source.title !== undefined && !boundedText(source.title, 512)) ||
      (source.title !== undefined &&
        (sensitiveKey.test(source.title) || privatePath.test(source.title))) ||
      (source.page !== undefined && !positiveInteger(source.page)) ||
      (source.startPage !== undefined && !positiveInteger(source.startPage)) ||
      (source.endPage !== undefined && !positiveInteger(source.endPage)) ||
      (source.page !== undefined &&
        (source.startPage !== undefined || source.endPage !== undefined)) ||
      (source.startPage !== undefined &&
        source.endPage !== undefined &&
        source.startPage > source.endPage) ||
      (source.fileId !== undefined && !boundedId(source.fileId)) ||
      (source.sourceId !== undefined && !boundedId(source.sourceId)) ||
      (source.accountId !== undefined && !boundedId(source.accountId)) ||
      (source.workspaceId !== undefined && !boundedId(source.workspaceId)) ||
      (source.version !== undefined && !positiveInteger(source.version)) ||
      (source.etag !== undefined && !boundedText(source.etag, 512)) ||
      (hasCatalogFields &&
        (source.kind !== "document" ||
          !boundedId(source.fileId) ||
          !boundedId(source.sourceId) ||
          !boundedId(source.accountId) ||
          !boundedId(source.workspaceId) ||
          !Number.isInteger(source.version) ||
          (source.version ?? 0) < 1 ||
          !boundedText(source.etag, 512)))
    ) {
      throw new Error("The draft source reference is invalid.");
    }
    return {
      id: source.id,
      kind: source.kind,
      ...(source.title?.trim() ? { title: source.title.trim() } : {}),
      ...(source.page !== undefined ? { page: source.page } : {}),
      ...(source.startPage !== undefined
        ? { startPage: source.startPage }
        : {}),
      ...(source.endPage !== undefined ? { endPage: source.endPage } : {}),
      ...(source.fileId ? { fileId: source.fileId } : {}),
      ...(source.sourceId ? { sourceId: source.sourceId } : {}),
      ...(source.accountId ? { accountId: source.accountId } : {}),
      ...(source.workspaceId ? { workspaceId: source.workspaceId } : {}),
      ...(source.version !== undefined ? { version: source.version } : {}),
      ...(source.etag ? { etag: source.etag } : {}),
    };
  });

const readSourceRefs = (
  value: unknown,
  owner: DraftOwner,
  activeWorkspaceId: string | undefined,
) => {
  if (
    !Array.isArray(value) ||
    value.length > 64 ||
    value.some((source) => !isRecord(source))
  ) {
    return;
  }
  try {
    const sources = validateSourceRefs(value as DraftSourceRef[]);
    return sources.every((source) =>
      sourceRefMatchesScope(source, owner, activeWorkspaceId),
    )
      ? sources
      : undefined;
  } catch {
    return;
  }
};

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
  sourceRefs: draft.sourceRefs.map((source) => ({ ...source })),
  ...(draft.confirmation ? { confirmation: { ...draft.confirmation } } : {}),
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
  if (
    !draft.permissions.canEdit ||
    draft.state === "completed" ||
    draft.state === "cancelled" ||
    draft.state === "executing"
  ) {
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
      execution: draft.state === "failed" ? undefined : draft.execution,
    },
    now,
  );
};

export const addTaskDraftSources = (
  draft: TaskDraft,
  sources: DraftSourceRef[],
  now = new Date(),
) => {
  if (!draft.permissions.canEdit || draft.state === "executing") {
    throw new Error("This draft cannot accept source references.");
  }
  const additions = validateSourceRefs(sources);
  if (
    additions.some(
      (source) =>
        !sourceRefMatchesScope(source, draft.owner, draft.activeWorkspaceId),
    )
  ) {
    throw new Error(
      "The source reference does not match the active authenticated workspace.",
    );
  }
  const seen = new Set(draft.sourceRefs.map((source) => source.id));
  const next = additions.filter((source) => !seen.has(source.id));
  if (next.length === 0) return draft;
  return withRevision(
    draft,
    "source reference added",
    {
      sourceRefs: [...draft.sourceRefs, ...next],
      state: "collecting",
      confirmation: undefined,
    },
    now,
  );
};

export const removeTaskDraftSource = (
  draft: TaskDraft,
  sourceId: string,
  now = new Date(),
) => {
  if (!draft.permissions.canEdit || draft.state === "executing") {
    throw new Error("This draft cannot remove source references.");
  }
  if (!draft.sourceRefs.some((source) => source.id === sourceId)) return draft;
  return withRevision(
    draft,
    "source reference removed",
    {
      sourceRefs: draft.sourceRefs.filter((source) => source.id !== sourceId),
      state: "collecting",
      confirmation: undefined,
    },
    now,
  );
};

export const setTaskDraftScope = (
  draft: TaskDraft,
  scope: {
    activeOrganizationId?: string;
    activeWorkspaceId?: string;
  },
  now = new Date(),
) => {
  if (!draft.permissions.canEdit || draft.state === "executing") {
    throw new Error("This draft cannot change scope.");
  }
  if (
    (scope.activeOrganizationId !== undefined &&
      !boundedId(scope.activeOrganizationId)) ||
    (scope.activeWorkspaceId !== undefined &&
      !boundedId(scope.activeWorkspaceId))
  ) {
    throw new Error("The selected scope is invalid.");
  }
  if (
    scope.activeOrganizationId === draft.activeOrganizationId &&
    scope.activeWorkspaceId === draft.activeWorkspaceId
  ) {
    return draft;
  }
  return withRevision(
    draft,
    "active scope changed",
    {
      ...(scope.activeOrganizationId !== undefined
        ? { activeOrganizationId: scope.activeOrganizationId }
        : {}),
      ...(scope.activeWorkspaceId !== undefined
        ? { activeWorkspaceId: scope.activeWorkspaceId }
        : {}),
      state: "collecting",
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
      new RegExp(
        `(?:^|[,.!?;]\\s*|\\b)(?:${labels})\\s*(?:is|to|:|=)\\s*(.+?)(?=(?:[,;.]\\s+[A-Za-z][A-Za-z ]{1,30}\\s*(?:is|to|:|=))|$)`,
        "i",
      ),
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
    const electrical = /\b(?:electrical|electrician|electric)\b/i.test(text);
    const responsible = text.match(
      /(?:responsible person|contact|owner)(?:\s+is|\s*:)\s*([A-Za-z][A-Za-z .'-]{1,80})(?=[,.!?;]|$)/i,
    );
    if (registration) {
      const prefix = cleanPhrase(registration[1]);
      values.businessName ??= `${prefix} ${/shop/i.test(text) ? "shop" : "business"}`;
      values.contactName ??= prefix.split(/\s+/)[0] ?? prefix;
      values.serviceArea ??= cleanPhrase(registration[2]);
      values.serviceType ??= electrical
        ? "Electrical services"
        : "Local services";
    }
    if (responsible?.[1]) values.contactName = cleanPhrase(responsible[1]);
    const electricalOnly = text.match(
      /(?:service|business type)(?:\s+is|\s*:)\s*([^,.!?;]+)/i,
    );
    if (electricalOnly?.[1])
      values.serviceType = cleanPhrase(electricalOnly[1]);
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
  if (!draft.permissions.canEdit || draft.state === "executing") {
    throw new Error("This draft cannot accept new values.");
  }
  if (sensitiveKey.test(text) || privatePath.test(text)) {
    throw new Error(
      "Credentials, OTP codes, recovery secrets, and authentication material are never collected in drafts.",
    );
  }
  if (!text.trim() || text.length > 20_000) {
    throw new Error("The draft instruction is empty or too long.");
  }
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) throw new Error("The draft action is unavailable.");

  const existingInput = draft.inputs.find(
    (input) => input.messageId === messageId,
  );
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
      working = withRevision(working, "user message edited", { values }, now);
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
      state: working.state === "confirmation" ? "collecting" : working.state,
      confirmation: undefined,
    },
    now,
  );
  next = refreshDraftState(next);
  return next;
};

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (!isRecord(value)) return JSON.stringify(value) ?? "undefined";
  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`)
    .join(",")}}`;
};

export const taskDraftFingerprint = (draft: TaskDraft) =>
  `${draft.id}:${taskDraftOwnerKey(draft.owner)}:${encodeURIComponent(
    stableStringify({
      action: draft.intendedAction,
      owner: taskDraftOwnerKey(draft.owner),
      organization: draft.activeOrganizationId ?? null,
      workspace: draft.activeWorkspaceId ?? null,
      parentExecutionId: draft.parentExecutionId ?? null,
      parentExecutionVersion: draft.parentExecutionVersion ?? null,
      completionAction: draft.completionAction ?? null,
      values: draft.values,
      sourceRefs: draft.sourceRefs,
    }),
  )}`;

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
  draft.confirmation.draftId === draft.id &&
  draft.confirmation.draftRevision === draft.revision &&
  draft.confirmation.action === draft.intendedAction &&
  draft.confirmation.recipient ===
    (draft.values.recipient ??
      getTaskDraftDefinition(draft.intendedAction)?.recipient) &&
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
  const confirmation = draft.confirmation;
  if (!confirmation) {
    throw new Error("The exact confirmation is unavailable.");
  }
  const operationId = `${draft.id}:${draft.revision}:${definition.operation}`;
  return withRevision(
    draft,
    "authorized execution",
    {
      state: "executing",
      execution: {
        id: operationId,
        operation: definition.operation,
        idempotencyKey: `obarito-${draft.id}-${confirmation.id}`,
        status: "executing",
        dispatchStatus: "pending",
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
    | {
        status: "completed";
        receiptId: string;
        result?: Record<string, unknown>;
        version?: string;
      }
    | { status: "failed"; error: string }
    | {
        status: "executing";
        result?: Record<string, unknown>;
        version?: string;
      },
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
        dispatchStatus: "settled",
        ...(result.status === "completed"
          ? {
              receiptId: result.receiptId,
              result: result.result,
              ...("version" in result && result.version
                ? { version: result.version }
                : {}),
            }
          : {}),
        ...(result.status === "failed" ? { error: result.error } : {}),
        ...(result.status === "executing" && result.result
          ? { result: result.result }
          : {}),
        ...("version" in result && result.version
          ? { version: result.version }
          : {}),
      },
    },
    now,
  );
};

export const markTaskDraftExecutionStarted = (
  draft: TaskDraft,
  executionId: string,
  now = new Date(),
) => {
  if (
    draft.execution?.id !== executionId ||
    draft.execution.dispatchStatus !== "pending"
  ) {
    throw new Error("The service operation was already dispatched.");
  }
  return withRevision(
    draft,
    "execution dispatch started",
    {
      execution: {
        ...draft.execution,
        dispatchStatus: "started",
      },
    },
    now,
  );
};

export const retryTaskDraftExecution = (draft: TaskDraft, now = new Date()) => {
  if (draft.state !== "failed" || !draft.execution) {
    throw new Error("Only a failed service operation can be retried.");
  }
  return withRevision(
    draft,
    "retry authorized execution",
    {
      state: "executing",
      execution: {
        ...draft.execution,
        status: "executing",
        dispatchStatus: "pending",
        error: undefined,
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
  if (draft.state === "executing" || draft.state === "failed") {
    throw new Error(
      "An executing operation cannot be paused; recover the authoritative service status first.",
    );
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
  if (draft.state === "executing") {
    throw new Error(
      "The operation is already dispatched. Its authoritative status cannot be locally cancelled.",
    );
  }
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
  const restored = {
    ...draft,
    ...previous.snapshot,
    revision: draft.revision + 1,
    ...(previous.snapshot.state === "confirmation"
      ? { state: "collecting" as const, confirmation: undefined }
      : {}),
    history: draft.history.slice(0, -1),
    updatedAt: now.toISOString(),
  };
  return refreshDraftState(restored);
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
  if (!draft.execution.version) {
    throw new Error(
      "The completed record has no authoritative ETag; it must be reloaded before amendment or cancellation.",
    );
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
    parentExecutionVersion: draft.execution.version,
    completionAction: action,
  };
};

export const nextTaskDraftQuestion = (draft: TaskDraft) => {
  const definition = getTaskDraftDefinition(draft.intendedAction);
  if (!definition) return "This draft action is unavailable.";
  const uncertain = draft.uncertain[0];
  if (uncertain) {
    const field = definition.fields.find(
      (candidate) => candidate.key === uncertain,
    );
    return `You provided more than one value for ${field?.label.toLowerCase() ?? uncertain}. Say "change ... to ..." with the exact value you want.`;
  }
  const missing = draft.missing[0];
  if (missing) {
    return (
      definition.fields.find((candidate) => candidate.key === missing)
        ?.prompt ?? `What is ${missing}?`
    );
  }
  return `Review version ${draft.revision}: confirm the exact action, recipient, and values before submission.`;
};

export const taskDraftReadback = (draft: TaskDraft) => {
  const definition = getTaskDraftDefinition(draft.intendedAction);
  const fields = definition?.fields ?? [];
  const values = fields
    .filter((field) => draft.values[field.key]?.trim())
    .map((field) => `- ${field.label}: ${draft.values[field.key].trim()}`);
  const sources = draft.sourceRefs.map((source) => {
    const selection = source.page
      ? `, page ${source.page}`
      : source.startPage !== undefined || source.endPage !== undefined
        ? `, pages ${source.startPage ?? "?"}-${source.endPage ?? "?"}`
        : "";
    return `- Source: ${source.title ?? source.id} (${source.id}${selection})`;
  });
  return [
    `### ${definition?.title ?? "Service request"} · version ${draft.revision}`,
    `- Intended action: ${draft.intendedAction}`,
    ...values,
    ...(draft.parentExecutionId
      ? [`- Completed record: ${draft.parentExecutionId}`]
      : []),
    ...(draft.parentExecutionVersion
      ? [`- Completed record version: ${draft.parentExecutionVersion}`]
      : []),
    ...(draft.completionAction ? [`- Change: ${draft.completionAction}`] : []),
    ...sources,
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

const readConfirmation = (
  candidate: unknown,
): TaskDraftConfirmation | undefined => {
  if (
    !isRecord(candidate) ||
    !boundedId(candidate.id) ||
    !boundedId(candidate.draftId) ||
    !Number.isInteger(candidate.draftRevision) ||
    typeof candidate.action !== "string" ||
    typeof candidate.recipient !== "string" ||
    !boundedText(candidate.fingerprint, 40_000) ||
    typeof candidate.createdAt !== "string"
  ) {
    return;
  }
  return {
    id: candidate.id,
    draftId: candidate.draftId,
    draftRevision: candidate.draftRevision as number,
    action: candidate.action,
    recipient: candidate.recipient,
    fingerprint: candidate.fingerprint,
    createdAt: candidate.createdAt,
  };
};

const readExecution = (candidate: unknown): TaskDraftExecution | undefined => {
  if (
    !isRecord(candidate) ||
    typeof candidate.id !== "string" ||
    !boundedId(candidate.id, 300) ||
    typeof candidate.operation !== "string" ||
    typeof candidate.idempotencyKey !== "string" ||
    candidate.idempotencyKey.length > 200 ||
    !["executing", "completed", "failed"].includes(
      candidate.status as string,
    ) ||
    !["pending", "started", "settled"].includes(
      candidate.dispatchStatus as string,
    )
  ) {
    return;
  }
  return {
    id: candidate.id,
    operation: candidate.operation,
    idempotencyKey: candidate.idempotencyKey,
    status: candidate.status as TaskDraftExecution["status"],
    dispatchStatus:
      candidate.dispatchStatus as TaskDraftExecution["dispatchStatus"],
    ...(typeof candidate.receiptId === "string"
      ? { receiptId: candidate.receiptId }
      : {}),
    ...(typeof candidate.version === "string"
      ? { version: candidate.version }
      : {}),
    ...(typeof candidate.error === "string" ? { error: candidate.error } : {}),
    ...(isRecord(candidate.result)
      ? { result: candidate.result as Record<string, unknown> }
      : {}),
  };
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
    "parentExecutionVersion",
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
  const activeWorkspaceId = boundedId(value.activeWorkspaceId)
    ? value.activeWorkspaceId
    : undefined;
  const sourceRefs = readSourceRefs(value.sourceRefs, owner, activeWorkspaceId);
  if (!sourceRefs) return;
  const inputs: TaskDraftInput[] = [];
  for (const input of value.inputs) {
    const inputValues = isRecord(input)
      ? readStringRecord(input.values)
      : undefined;
    if (
      !isRecord(input) ||
      !boundedId(input.messageId) ||
      typeof input.text !== "string" ||
      sensitiveKey.test(input.text) ||
      privatePath.test(input.text) ||
      !inputValues
    ) {
      return;
    }
    try {
      validateDraftValues(definitions[value.intendedAction], inputValues);
    } catch {
      return;
    }
    inputs.push({
      messageId: input.messageId,
      text: input.text,
      values: inputValues,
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
    if (entry.snapshot.sourceRefs !== undefined) {
      const historySourceRefs = readSourceRefs(
        entry.snapshot.sourceRefs,
        owner,
        activeWorkspaceId,
      );
      if (!historySourceRefs) return;
      historySnapshot.sourceRefs = historySourceRefs;
    }
    try {
      validateDraftValues(definitions[value.intendedAction], historyValues);
    } catch {
      return;
    }
    if (entry.snapshot.confirmation !== undefined) {
      const confirmation = readConfirmation(entry.snapshot.confirmation);
      if (
        !confirmation ||
        confirmation.draftId !== value.id ||
        confirmation.action !== value.intendedAction
      ) {
        return;
      }
      historySnapshot.confirmation = confirmation;
    }
    if (entry.snapshot.execution !== undefined) {
      const execution = readExecution(entry.snapshot.execution);
      if (!execution) return;
      historySnapshot.execution = execution;
    }
    history.push({
      revision: entry.revision as number,
      reason: entry.reason,
      snapshot: historySnapshot,
    });
  }
  let confirmation: TaskDraftConfirmation | undefined;
  if (value.confirmation !== undefined) {
    confirmation = readConfirmation(value.confirmation);
    if (
      !confirmation ||
      confirmation.draftId !== value.id ||
      confirmation.action !== value.intendedAction
    ) {
      return;
    }
  }
  let execution: TaskDraftExecution | undefined;
  if (value.execution !== undefined) {
    execution = readExecution(value.execution);
    if (!execution) return;
  }
  if (
    (value.completionAction !== undefined &&
      (typeof value.parentExecutionId !== "string" ||
        !boundedId(value.parentExecutionId, 300) ||
        typeof value.parentExecutionVersion !== "string" ||
        !boundedText(value.parentExecutionVersion, 512) ||
        !["amend", "cancel"].includes(value.completionAction as string))) ||
    ((value.parentExecutionId !== undefined ||
      value.parentExecutionVersion !== undefined) &&
      value.completionAction !== "amend" &&
      value.completionAction !== "cancel")
  ) {
    return;
  }
  return {
    schemaVersion: TASK_DRAFT_SCHEMA_VERSION,
    id: value.id,
    owner,
    ...(boundedId(value.activeOrganizationId)
      ? { activeOrganizationId: value.activeOrganizationId }
      : {}),
    ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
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
    ...(typeof value.parentExecutionVersion === "string"
      ? { parentExecutionVersion: value.parentExecutionVersion }
      : {}),
    ...(value.completionAction === "amend" ||
    value.completionAction === "cancel"
      ? { completionAction: value.completionAction }
      : {}),
    inputs,
    history,
    updatedAt: value.updatedAt,
  };
};

export type TaskDraftStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export type TaskDraftTombstone = {
  generation: string;
  revision: number;
  terminalStatus: "completed" | "cancelled" | "failed" | "deleted";
  clearedAt: string;
  expiresAt: string;
};

type TaskDraftIndex = {
  activeByScope: Record<string, string>;
  drafts: TaskDraft[];
  tombstones: Record<string, TaskDraftTombstone>;
};

const readDraftIndex = (
  owner: DraftOwner,
  storage?: TaskDraftStorage,
): TaskDraftIndex => {
  if (!storage) return { activeByScope: {}, drafts: [], tombstones: {} };
  const raw = storage.getItem(taskDraftStoreKey(owner));
  if (!raw) return { activeByScope: {}, drafts: [], tombstones: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      !isRecord(parsed) ||
      !Array.isArray(parsed.drafts) ||
      (parsed.activeByScope !== undefined && !isRecord(parsed.activeByScope))
    ) {
      return { activeByScope: {}, drafts: [], tombstones: {} };
    }
    const drafts = parsed.drafts.flatMap((draft) => {
      const valid = readTaskDraft(draft, owner);
      return valid ? [valid] : [];
    });
    const activeByScope: Record<string, string> = {};
    if (isRecord(parsed.activeByScope)) {
      for (const [scope, draftId] of Object.entries(parsed.activeByScope)) {
        if (typeof draftId === "string") activeByScope[scope] = draftId;
      }
    }
    if (
      typeof parsed.activeId === "string" &&
      activeByScope[taskDraftScopeKey()] === undefined
    ) {
      activeByScope[taskDraftScopeKey()] = parsed.activeId;
    }
    const tombstones: Record<string, TaskDraftTombstone> = {};
    if (isRecord(parsed.tombstones)) {
      const now = Date.now();
      for (const [draftId, candidate] of Object.entries(parsed.tombstones)) {
        if (
          !boundedId(draftId) ||
          !isRecord(candidate) ||
          candidate.generation !== draftId ||
          !Number.isInteger(candidate.revision) ||
          (candidate.revision as number) < 0 ||
          !["completed", "cancelled", "failed", "deleted"].includes(
            candidate.terminalStatus as string,
          ) ||
          typeof candidate.clearedAt !== "string" ||
          typeof candidate.expiresAt !== "string"
        ) {
          continue;
        }
        const expiresAt = Date.parse(candidate.expiresAt);
        if (!Number.isFinite(expiresAt) || expiresAt <= now) continue;
        tombstones[draftId] = {
          generation: draftId,
          revision: candidate.revision as number,
          terminalStatus: candidate.terminalStatus as
            | "completed"
            | "cancelled"
            | "failed"
            | "deleted",
          clearedAt: candidate.clearedAt,
          expiresAt: candidate.expiresAt,
        };
      }
    }
    return { activeByScope, drafts, tombstones };
  } catch {
    return { activeByScope: {}, drafts: [], tombstones: {} };
  }
};

const browserStorage = () => {
  if (typeof window === "undefined") return;
  try {
    return window.localStorage;
  } catch {
    return;
  }
};

const boundedTombstones = (tombstones: Record<string, TaskDraftTombstone>) =>
  Object.fromEntries(
    Object.entries(tombstones)
      .sort(
        ([, left], [, right]) =>
          Date.parse(right.clearedAt) - Date.parse(left.clearedAt),
      )
      .slice(0, TASK_DRAFT_TOMBSTONE_LIMIT),
  );

export const listTaskDrafts = (
  owner: DraftOwner,
  scopeOrStorage: TaskDraftScope | TaskDraftStorage = {},
  storage?: TaskDraftStorage,
) => {
  const resolvedStorage =
    "getItem" in scopeOrStorage
      ? scopeOrStorage
      : (storage ?? browserStorage());
  const scope = "getItem" in scopeOrStorage ? {} : scopeOrStorage;
  const scopeKey = taskDraftScopeKey(scope);
  return readDraftIndex(owner, resolvedStorage).drafts.filter(
    (draft) => taskDraftScopeKey(taskDraftScope(draft)) === scopeKey,
  );
};

export const activeTaskDraft = (
  owner: DraftOwner,
  service?: DraftService,
  scopeOrStorage: TaskDraftScope | TaskDraftStorage = {},
  storage?: TaskDraftStorage,
) => {
  const resolvedStorage =
    "getItem" in scopeOrStorage
      ? scopeOrStorage
      : (storage ?? browserStorage());
  const scope = "getItem" in scopeOrStorage ? {} : scopeOrStorage;
  const scopeKey = taskDraftScopeKey(scope);
  const index = readDraftIndex(owner, resolvedStorage);
  const scoped = index.drafts.filter(
    (draft) => taskDraftScopeKey(taskDraftScope(draft)) === scopeKey,
  );
  const byId = scoped.find(
    (draft) => draft.id === index.activeByScope[scopeKey],
  );
  if (byId && (!service || byId.service === service)) return byId;
  return [...scoped]
    .reverse()
    .find((draft) => !service || draft.service === service);
};

type TaskDraftPersistenceOptions = {
  activate?: boolean;
  executionCommit?: boolean;
};

export const commitTaskDraftPersistence = (
  draft: TaskDraft,
  storage: TaskDraftStorage | undefined = browserStorage(),
  options: TaskDraftPersistenceOptions = {},
) => {
  if (!storage) {
    if (typeof window !== "undefined") {
      throw new Error(
        "Draft persistence is unavailable in this browser. The request was not changed.",
      );
    }
    return draft;
  }
  const valid = readTaskDraft(draft, draft.owner);
  if (!valid) throw new Error("The draft cannot be persisted safely.");
  const index = readDraftIndex(draft.owner, storage);
  if (index.tombstones[valid.id]) {
    throw new Error(
      "A cleared draft generation cannot be recreated by a stale writer.",
    );
  }
  const current = index.drafts.find((candidate) => candidate.id === valid.id);
  if (current) {
    if (valid.revision < current.revision) {
      throw new Error(
        "A stale draft revision cannot replace the persisted version.",
      );
    }
    if (
      valid.revision === current.revision &&
      JSON.stringify(valid) !== JSON.stringify(current)
    ) {
      throw new Error(
        "A concurrent draft update already owns this exact revision.",
      );
    }
    const unchanged =
      valid.revision === current.revision &&
      JSON.stringify(valid) === JSON.stringify(current);
    if (
      (current.state === "executing" ||
        current.state === "completed" ||
        current.state === "cancelled") &&
      !unchanged &&
      (!options.executionCommit ||
        !current.execution ||
        valid.execution?.id !== current.execution.id)
    ) {
      throw new Error(
        "A stale editable draft cannot replace an immutable execution state.",
      );
    }
  }
  const scopeKey = taskDraftScopeKey(taskDraftScope(valid));
  const drafts = index.drafts.filter((candidate) => candidate.id !== valid.id);
  storage.setItem(
    taskDraftStoreKey(draft.owner),
    JSON.stringify({
      activeByScope: {
        ...index.activeByScope,
        ...(options.activate === false ? {} : { [scopeKey]: valid.id }),
      },
      drafts: [...drafts, valid].slice(-20),
      tombstones: boundedTombstones(index.tombstones),
    }),
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("obarito-task-draft-changed", {
        detail: { draftId: valid.id, owner: valid.owner },
      }),
    );
  }
  return valid;
};

export const saveTaskDraft = async (
  draft: TaskDraft,
  storage: TaskDraftStorage | undefined = browserStorage(),
  options: TaskDraftPersistenceOptions = {},
) =>
  withTaskDraftLock(taskDraftOwnerKey(draft.owner), "all-scopes", () =>
    commitTaskDraftPersistence(draft, storage, options),
  );

const commitTaskDraftClear = (
  owner: DraftOwner,
  draftId: string,
  storage: TaskDraftStorage | undefined,
) => {
  if (!storage) return;
  const index = readDraftIndex(owner, storage);
  const removing = index.drafts.find((draft) => draft.id === draftId);
  if (!removing) return;
  const activeByScope = { ...index.activeByScope };
  const key = taskDraftScopeKey(taskDraftScope(removing));
  if (activeByScope[key] === draftId) delete activeByScope[key];
  const now = Date.now();
  const tombstones = {
    ...index.tombstones,
    [removing.id]: {
      generation: removing.id,
      revision: removing.revision,
      terminalStatus:
        removing.state === "completed" ||
        removing.state === "cancelled" ||
        removing.state === "failed"
          ? removing.state
          : ("deleted" as const),
      clearedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + TASK_DRAFT_TOMBSTONE_TTL_MS).toISOString(),
    },
  };
  storage.setItem(
    taskDraftStoreKey(owner),
    JSON.stringify({
      activeByScope,
      drafts: index.drafts.filter((draft) => draft.id !== draftId),
      tombstones: boundedTombstones(tombstones),
    }),
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("obarito-task-draft-changed", {
        detail: { draftId, owner, cleared: true },
      }),
    );
  }
};

export const clearTaskDraft = async (
  owner: DraftOwner,
  draftId: string,
  storage: TaskDraftStorage | undefined = browserStorage(),
) =>
  withTaskDraftLock(taskDraftOwnerKey(owner), "all-scopes", () =>
    commitTaskDraftClear(owner, draftId, storage),
  );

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
  reconcile?: boolean;
};

export const processConversationDraftInput = async (
  text: string,
  owner: DraftOwner,
  messageId = newId(),
  scope: TaskDraftScope = {},
  storage: TaskDraftStorage | undefined = browserStorage(),
): Promise<ConversationDraftResult> => {
  let draft = activeTaskDraft(owner, undefined, scope, storage);
  const lower = text.trim().toLowerCase();
  const action = detectDraftAction(text);
  let completionChange = false;

  if (!draft && !action) return { handled: false, message: "" };
  if (
    draft?.state === "completed" &&
    /^(?:amend|change|cancel) (?:the )?completed record\b/i.test(text)
  ) {
    draft = createCompletedRecordChange(
      draft,
      lower.startsWith("cancel") ? "cancel" : "amend",
    );
    completionChange = true;
  }
  if (
    action &&
    (!draft || draft.state === "completed" || draft.state === "cancelled")
  ) {
    draft = createTaskDraft({
      owner,
      action,
      ...scope,
    });
  }

  if (!draft) return { handled: false, message: "" };
  if ((draft.state === "completed" || draft.state === "cancelled") && !action) {
    return { handled: false, message: "" };
  }
  if (completionChange) {
    await saveTaskDraft(draft, storage);
    return {
      handled: true,
      message: `${taskDraftReadback(draft)}\n\nThis child request references the immutable completed receipt. Review and confirm it as a separate mutation.`,
      draft,
    };
  }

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
    if (draft.state === "executing") {
      return {
        handled: true,
        message:
          "This exact execution is already dispatched. No duplicate operation was started.",
        draft,
      };
    }
    if (!draft.confirmation) {
      throw new Error("Confirm the exact version before submission.");
    }
    draft = beginTaskDraftExecution(draft, draft.confirmation.id);
  } else if (
    lower === "retry" ||
    lower === "retry submission" ||
    lower === "retry confirmed version" ||
    lower === "check status" ||
    lower === "reload service status" ||
    lower === "resume interrupted submission"
  ) {
    if (draft.state === "executing") {
      return {
        handled: true,
        message:
          "The confirmed operation is already pending with the same idempotency key.",
        draft,
        reconcile: true,
      };
    }
    draft = retryTaskDraftExecution(draft);
  } else {
    const definition = getTaskDraftDefinition(draft.intendedAction);
    if (
      !definition ||
      Object.keys(extractionPatterns(definition, text)).length === 0
    ) {
      return { handled: false, message: "" };
    }
    draft = applyTaskDraftInput(draft, text, messageId);
  }
  await saveTaskDraft(draft, storage);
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
    ...(draft.state === "executing" &&
    draft.execution?.dispatchStatus === "pending"
      ? { execute: true }
      : {}),
  };
};
