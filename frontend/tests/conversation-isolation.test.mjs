import assert from "node:assert/strict";
import { test } from "node:test";

test("provisional conversation IDs do not collide on former 32-bit hash inputs", async () => {
  const { provisionalConversationId } = await import(
    "../lib/conversation-provisional.ts"
  );
  const first = provisionalConversationId(
    { kind: "guest", id: "2xx0c720cd" },
    "thread-1",
  );
  const second = provisionalConversationId(
    { kind: "guest", id: "masxob2p41" },
    "thread-1",
  );

  assert.notEqual(first, second);
  assert.equal(
    provisionalConversationId(
      { kind: "guest", id: "2xx0c720cd" },
      "thread-1",
    ),
    first,
  );
});

test("draft owner access remains pending until authorized identity resolves", async () => {
  const ownerModule = await import("../lib/task-draft-owner.ts");

  assert.equal(ownerModule.taskDraftOwnerReady(), false);
  assert.throws(
    () => ownerModule.currentTaskDraftOwner(),
    /still resolving/i,
  );
  const authenticated = ownerModule.draftOwnerFromUser({
    id: "account-1",
    obaritoKind: "authenticated",
  });
  ownerModule.configureTaskDraftOwner(authenticated);
  assert.equal(ownerModule.taskDraftOwnerReady(), true);
  assert.deepEqual(ownerModule.currentTaskDraftOwner(), {
    kind: "authenticated",
    id: "account-1",
  });
});

test("authenticated display names never become account scope identifiers", async () => {
  const { conversationIdentityScope } = await import(
    "../lib/conversation-scope.ts"
  );

  assert.throws(
    () =>
      conversationIdentityScope({
        name: "Same Display Name",
        obaritoKind: "authenticated",
      }),
    /stable scope identifier/,
  );
  assert.notEqual(
    conversationIdentityScope({
      id: "account-1",
      name: "Same Display Name",
    }).id,
    conversationIdentityScope({
      id: "account-2",
      name: "Same Display Name",
    }).id,
  );
});

