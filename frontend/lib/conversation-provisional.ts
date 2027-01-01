import type { ConversationIdentityScope } from "./conversation-scope.ts";

const registry = new Map<string, string>();

const browserStorage = () => {
  if (typeof window === "undefined") return;
  try {
    return window.localStorage;
  } catch {
    return;
  }
};

const registryKey = (
  scope: ConversationIdentityScope,
  threadId: string,
) =>
  `obarito-provisional-conversation:${encodeURIComponent(
    JSON.stringify([scope.kind, scope.id, threadId]),
  )}`;

export const isProvisionalConversationId = (value: string) =>
  /^local:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

export const provisionalConversationId = (
  scope: ConversationIdentityScope,
  threadId: string,
) => {
  const key = registryKey(scope, threadId);
  const existing = registry.get(key);
  if (existing) return existing;
  const storage = browserStorage();
  try {
    const persisted = storage?.getItem(key);
    if (persisted && isProvisionalConversationId(persisted)) {
      registry.set(key, persisted);
      return persisted;
    }
  } catch {}
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure conversation identifiers are unavailable.");
  }
  const id = `local:${globalThis.crypto.randomUUID()}`;
  registry.set(key, id);
  try {
    storage?.setItem(key, id);
  } catch {}
  return id;
};

