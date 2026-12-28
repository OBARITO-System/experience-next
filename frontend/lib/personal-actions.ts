export const PERSONAL_ACTION_OPERATIONS = [
  "personal.context.get",
  "personal.profile.get",
  "personal.profile.set",
  "assistant.profile.get",
  "assistant.profile.set",
  "memory.list",
  "memory.save",
  "memory.revoke",
  "memory.restore",
  "task.create",
  "task.find",
  "task.update",
  "document.store",
  "document.retrieve",
  "conversation.find",
  "conversation.output.retrieve",
  "contribution.draft",
  "contribution.consent",
  "contribution.list",
  "contribution.publish",
  "contribution.review",
  "contribution.withdraw",
] as const;

export type PersonalActionOperation =
  (typeof PERSONAL_ACTION_OPERATIONS)[number];

export type PersonalActionEnvelope = {
  operationId: string;
  operation: PersonalActionOperation;
  arguments: Record<string, unknown>;
};

type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

const operations = new Set<string>(PERSONAL_ACTION_OPERATIONS);

const hasIdentityOverride = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(hasIdentityOverride);
  if (!isRecord(value)) return false;
  const blocked = new Set([
    "tenantId",
    "actorId",
    "identityId",
    "authorization",
    "cookie",
    "token",
  ]);
  return Object.entries(value).some(
    ([key, nested]) => blocked.has(key) || hasIdentityOverride(nested),
  );
};

export const readPersonalAction = (
  value: unknown,
): PersonalActionEnvelope | undefined => {
  if (!isRecord(value)) return;
  const operationId = uuid(value.operationId)
    ? value.operationId
    : uuid(value.actionId)
      ? value.actionId
      : undefined;
  const operation = value.operation;
  const args = value.arguments;
  if (
    !operationId ||
    typeof operation !== "string" ||
    !operations.has(operation) ||
    !isRecord(args) ||
    hasIdentityOverride(args)
  ) {
    return;
  }
  return {
    operationId,
    operation: operation as PersonalActionOperation,
    arguments: args,
  };
};

export const requestPersonalAction = async (
  action: PersonalActionEnvelope,
  fetcher: Fetcher = fetch,
) => {
  const validated = readPersonalAction(action);
  if (!validated) {
    throw new Error("The proposed action is not supported.");
  }
  return fetcher("/api/platform/personal/capabilities/actions", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "idempotency-key": `obarito-${validated.operationId}`,
    },
    body: JSON.stringify(validated),
  });
};
