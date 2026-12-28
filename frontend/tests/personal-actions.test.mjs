import assert from "node:assert/strict";
import { test } from "node:test";

const operationId = "01943e3a-1234-7abc-8def-0123456789ab";

test("personal action confirmation uses the exact Experience gateway envelope", async () => {
  const { readPersonalAction, requestPersonalAction } =
    await import("../lib/personal-actions.ts");
  const metadata = {
    actionId: operationId,
    operation: "task.create",
    arguments: {
      title: "Follow up",
      conversationId: "conversation-1",
    },
  };
  const action = readPersonalAction(metadata);
  assert.deepEqual(action, {
    operationId,
    operation: "task.create",
    arguments: metadata.arguments,
  });

  const calls = [];
  const response = await requestPersonalAction(action, async (path, init) => {
    calls.push({ path, init });
    return Response.json({ operationId, status: "accepted" }, { status: 202 });
  });
  assert.equal(response.status, 202);
  assert.equal(calls[0].path, "/api/platform/personal/capabilities/actions");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(
    calls[0].init.headers["idempotency-key"],
    `obarito-${operationId}`,
  );
  assert.deepEqual(JSON.parse(calls[0].init.body), action);
});

test("personal action confirmation fails closed on unknown or forged proposals", async () => {
  const { readPersonalAction } = await import("../lib/personal-actions.ts");

  assert.equal(
    readPersonalAction({
      operationId,
      operation: "unknown.execute",
      arguments: {},
    }),
    undefined,
  );
  assert.equal(
    readPersonalAction({
      operationId,
      operation: "memory.save",
      arguments: { tenantId: "other-tenant" },
    }),
    undefined,
  );
  assert.equal(
    readPersonalAction({
      operationId: "not-a-uuid",
      operation: "task.create",
      arguments: { title: "Follow up" },
    }),
    undefined,
  );
});
