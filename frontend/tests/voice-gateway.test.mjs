import assert from "node:assert/strict";
import { test } from "node:test";

test("voice gateway forwards the session cookie and rejects client identity", async () => {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    calls.push({ input: String(input), init });
    return Response.json(
      {
        url: "wss://voice.example",
        token: "fixture-livekit-token",
      },
      { status: 200 },
    );
  };
  const { proxyPlatformResource } = await import("../lib/platform-gateway.ts");

  const response = await proxyPlatformResource(
    new Request("https://frontend.example/api/platform/voice/token", {
      method: "POST",
      headers: {
        authorization: "Bearer client-controlled",
        cookie:
          "obarito_session=fixture-session-token-1234567890abcdef; other=ignored",
        "content-type": "application/json",
      },
      body: "{}",
    }),
    {
      path: ["voice", "token"],
      session: "fixture-session-token-1234567890abcdef",
      experienceUrl: "https://experience.example",
      fetcher,
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    url: "wss://voice.example",
    token: "fixture-livekit-token",
  });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].input,
    "https://experience.example/api/platform/voice/token",
  );
  const headers = new Headers(calls[0].init.headers);
  assert.equal(
    headers.get("cookie"),
    "obarito_session=fixture-session-token-1234567890abcdef",
  );
  assert.equal(headers.get("authorization"), null);
});

test("voice gateway preserves authenticated private-resource failures", async () => {
  const { proxyPlatformResource } = await import("../lib/platform-gateway.ts");
  const response = await proxyPlatformResource(
    new Request("https://frontend.example/api/platform/voice/token", {
      method: "POST",
      headers: {
        cookie: "obarito_session=fixture-session-token-1234567890abcdef",
      },
      body: "{}",
    }),
    {
      path: ["voice", "token"],
      session: "fixture-session-token-1234567890abcdef",
      experienceUrl: "https://experience.example",
      fetcher: async () =>
        Response.json(
          {
            code: "VOICE_NOT_ENTITLED",
            detail: "not exposed by the client contract",
          },
          { status: 403 },
        ),
    },
  );

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    code: "VOICE_NOT_ENTITLED",
    detail: "not exposed by the client contract",
  });
});

test("voice gateway fails closed on paths outside the platform allowlist", async () => {
  const { validatePlatformPath } = await import("../lib/platform-gateway.ts");

  assert.equal(validatePlatformPath(["voice", "token"]), true);
  assert.equal(validatePlatformPath(["admin", "token"]), false);
  assert.equal(validatePlatformPath(["voice", "../token"]), false);
});

test("LiveKit credentials are requested and validated from the gateway", async () => {
  const { requestLiveKitCredentials, validateLiveKitCredentials } =
    await import("../lib/voice-credentials.ts");

  const fixture = {
    url: "wss://voice.example",
    token: "fixture-livekit-token",
  };
  const request = async (input, init) => {
    assert.equal(input, "/api/platform/voice/token");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.accept, "application/json");
    return Response.json(fixture);
  };

  assert.deepEqual(await requestLiveKitCredentials(request), fixture);
  assert.throws(
    () =>
      validateLiveKitCredentials({
        url: "https://voice.example",
        token: fixture.token,
      }),
    /URL/,
  );
  assert.throws(
    () => validateLiveKitCredentials({ url: fixture.url, token: "" }),
    /token/,
  );
});

test("production Knowledge proxy preserves anonymous and guest search", async () => {
  const { proxyKnowledgeResource, resolveKnowledgeSession } =
    await import("../lib/knowledge-gateway.ts");
  const calls = [];
  let sessionLoads = 0;
  const fetcher = async (input, init) => {
    calls.push({ input: String(input), init });
    return Response.json({ items: [] });
  };
  const anonymous = await proxyKnowledgeResource(
    new Request(
      "https://frontend.example/api/knowledge/v1/public/knowledge/search?q=cobalt&language=en&limit=5&ignored=secret",
      {
        headers: {
          authorization: "Bearer client-controlled",
          "x-client-secret": "not-forwarded",
          "if-match": "not-forwarded-on-get",
        },
      },
    ),
    {
      path: ["v1", "public", "knowledge", "search"],
      experienceUrl: "http://experience:3080",
      fetcher,
    },
  );
  assert.equal(
    await resolveKnowledgeSession(
      ["v1", "public", "knowledge", "search"],
      undefined,
      async () => {
        sessionLoads += 1;
        return "unexpected-refreshed-session";
      },
    ),
    undefined,
  );
  const guest = await proxyKnowledgeResource(
    new Request(
      "https://frontend.example/api/knowledge/v1/public/knowledge/search?q=cobalt&language=en&limit=5",
      {
        headers: {
          authorization: "Bearer client-controlled",
          cookie:
            "obarito_session=fixture-session-token-1234567890abcdef; other=ignored",
        },
      },
    ),
    {
      path: ["v1", "public", "knowledge", "search"],
      session: "fixture-session-token-1234567890abcdef",
      experienceUrl: "http://experience:3080",
      fetcher,
    },
  );

  assert.equal(anonymous.status, 200);
  assert.equal(guest.status, 200);
  assert.equal(sessionLoads, 0);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].input,
    "http://experience:3080/api/obarito/knowledge/v1/public/knowledge/search?q=cobalt&language=en&limit=5",
  );
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.body, undefined);
  const anonymousHeaders = new Headers(calls[0].init.headers);
  assert.equal(anonymousHeaders.get("cookie"), null);
  assert.equal(anonymousHeaders.get("content-type"), null);
  assert.equal(anonymousHeaders.get("authorization"), null);
  assert.equal(anonymousHeaders.get("x-client-secret"), null);
  assert.equal(anonymousHeaders.get("if-match"), null);
  assert.equal(calls[1].input, calls[0].input);
  const headers = new Headers(calls[1].init.headers);
  assert.equal(
    headers.get("cookie"),
    "obarito_session=fixture-session-token-1234567890abcdef",
  );
  assert.equal(headers.get("origin"), "http://experience:3080");
  assert.equal(headers.get("authorization"), null);
});

test("private Knowledge paths retain strict route validation", async () => {
  const { validateKnowledgePath } = await import("../lib/knowledge-gateway.ts");

  assert.equal(validateKnowledgePath(["v1", "entities", "private"]), true);
  assert.equal(validateKnowledgePath(["v1", "../private"]), false);
  assert.equal(validateKnowledgePath([]), false);
});
