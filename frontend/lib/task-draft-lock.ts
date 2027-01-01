const processLocks = new Map<string, Promise<void>>();

const processLock = async <T,>(
  key: string,
  operation: () => T | Promise<T>,
) => {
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
};

export const taskDraftLockKey = (ownerKey: string, scopeKey: string) =>
  `obarito-task-draft:${ownerKey}:${scopeKey}`;

export const withTaskDraftLock = async <T,>(
  ownerKey: string,
  scopeKey: string,
  operation: () => T | Promise<T>,
) => {
  const key = taskDraftLockKey(ownerKey, scopeKey);
  if (typeof window === "undefined") return processLock(key, operation);
  const locks = navigator.locks;
  if (!locks) {
    throw new Error(
      "This browser cannot coordinate task draft writes safely across tabs.",
    );
  }
  return locks.request(key, operation);
};

