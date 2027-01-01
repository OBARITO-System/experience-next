import { conversationIdentityScope } from "./conversation-scope.ts";
import {
  taskDraftOwnerKey,
  type DraftOwner,
  type TaskDraftScope,
} from "./task-draft.ts";

const GUEST_ID_KEY = "obarito:guest-task-owner:v1";
const validScopeId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 160 &&
  /^[A-Za-z0-9._:@-]+$/.test(value);
let configuredOwner: DraftOwner | undefined;
let configuredScope: TaskDraftScope = {};
let ephemeralGuestId: string | undefined;
let identityResolved = false;

const newGuestId = () => {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure guest identity is unavailable.");
  }
  return globalThis.crypto.randomUUID();
};

export const browserGuestDraftOwner = (): DraftOwner => {
  if (typeof window === "undefined") return { kind: "guest", id: "guest" };
  try {
    let id = window.localStorage.getItem(GUEST_ID_KEY);
    if (!id || id.length > 160 || !/^[A-Za-z0-9._:@-]+$/.test(id)) {
      id = newGuestId();
      window.localStorage.setItem(GUEST_ID_KEY, id);
    }
    return { kind: "guest", id };
  } catch {
    ephemeralGuestId ??= newGuestId();
    return { kind: "guest", id: ephemeralGuestId };
  }
};

export const draftOwnerFromUser = (user: unknown): DraftOwner => {
  const identity = conversationIdentityScope(user);
  if (identity.kind === "guest" && identity.id === "guest") {
    return browserGuestDraftOwner();
  }
  if (!validScopeId(identity.id)) {
    throw new Error("The account has no valid stable scope identifier.");
  }
  return identity;
};

export const configureTaskDraftOwner = (owner: DraftOwner) => {
  configuredOwner = owner;
  identityResolved = true;
  configuredScope = {};
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(
        `obarito:task-scope:${taskDraftOwnerKey(owner)}`,
      );
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (
          parsed &&
          typeof parsed === "object" &&
          !Array.isArray(parsed)
        ) {
          const candidate = parsed as Record<string, unknown>;
          configuredScope = {
            ...(validScopeId(candidate.activeOrganizationId)
              ? { activeOrganizationId: candidate.activeOrganizationId }
              : {}),
            ...(validScopeId(candidate.activeWorkspaceId)
              ? { activeWorkspaceId: candidate.activeWorkspaceId }
              : {}),
          };
        }
      }
    } catch {
      try {
        window.localStorage.removeItem(
          `obarito:task-scope:${taskDraftOwnerKey(owner)}`,
        );
      } catch {}
    }
  }
};

export const taskDraftOwnerReady = () =>
  identityResolved && configuredOwner !== undefined;

export const currentTaskDraftOwner = () => {
  if (!identityResolved || !configuredOwner) {
    throw new Error(
      "The authorized account scope is still resolving. No draft was read or changed.",
    );
  }
  return configuredOwner;
};

export const configureTaskDraftScope = (scope: TaskDraftScope) => {
  configuredScope = scope;
  if (typeof window !== "undefined") {
    const owner = currentTaskDraftOwner();
    try {
      window.localStorage.setItem(
        `obarito:task-scope:${taskDraftOwnerKey(owner)}`,
        JSON.stringify(scope),
      );
    } catch {}
  }
};

export const currentTaskDraftScope = () => configuredScope;

