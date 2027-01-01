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
      body: JSON.stringify({
        conversationId: "conversation-123",
        generationCreatedAt: 1734567890123,
        captureConsent: true,
        textFallbackConsent: false,
      }),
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
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    conversationId: "conversation-123",
    generationCreatedAt: 1734567890123,
    captureConsent: true,
    textFallbackConsent: false,
  });
});

test("voice gateway preserves authenticated private-resource failures", async () => {
  const { proxyPlatformResource } = await import("../lib/platform-gateway.ts");
  const response = await proxyPlatformResource(
    new Request("https://frontend.example/api/platform/voice/token", {
      method: "POST",
      headers: {
        cookie: "obarito_session=fixture-session-token-1234567890abcdef",
      },
      body: JSON.stringify({
        conversationId: "conversation-123",
        generationCreatedAt: 1734567890123,
        captureConsent: true,
        textFallbackConsent: false,
      }),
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
  for (const root of [
    "organizations",
    "business",
    "government",
    "trust",
    "service-requests",
  ]) {
    assert.equal(validatePlatformPath([root, "fixture-id"]), true);
  }
  assert.equal(validatePlatformPath(["admin", "token"]), false);
  assert.equal(validatePlatformPath(["voice", "../token"]), false);
});

test("LiveKit credentials bind to the active conversation generation", async () => {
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
    assert.deepEqual(JSON.parse(init.body), {
      conversationId: "conversation-123",
      generationCreatedAt: 1734567890123,
      captureConsent: true,
      textFallbackConsent: false,
    });
    return Response.json(fixture);
  };

  assert.deepEqual(
    await requestLiveKitCredentials(
      {
        conversationId: "conversation-123",
        generationCreatedAt: 1734567890123,
      },
      request,
    ),
    fixture,
  );
  await assert.rejects(
    requestLiveKitCredentials(
      { conversationId: "", generationCreatedAt: -1 },
      request,
    ),
    /active conversation generation/,
  );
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

test("voice interruption uses one canonical LiveKit request until an ACK arrives", async () => {
  const {
    PlaybackInterruptController,
    VOICE_CONTROL_ACK_TOPIC,
    VOICE_CONTROL_TOPIC,
  } = await import("../lib/voice-control.ts");

  const requestId = "interrupt-123";
  const states = [];
  const controller = new PlaybackInterruptController(
    () => requestId,
    (state) => states.push(state),
  );
  const request = controller.begin();

  assert.deepEqual(request, {
    schemaVersion: "1.0.0",
    kind: "playback_interrupt",
    requestId,
  });
  assert.equal(
    JSON.stringify(request),
    '{"schemaVersion":"1.0.0","kind":"playback_interrupt","requestId":"interrupt-123"}',
  );
  assert.equal(VOICE_CONTROL_TOPIC, "obarito.voice.control.v1");
  assert.equal(VOICE_CONTROL_ACK_TOPIC, "obarito.voice.control.ack.v1");
  assert.equal(controller.begin(), undefined);
  assert.equal(controller.receive({ requestId }), undefined);
  assert.equal(
    controller.receive({
      schemaVersion: "1.0.0",
      kind: "playback_interrupt_ack",
      requestId,
      status: "rejected",
      error: "worker_busy",
    }),
    "rejected",
  );
  assert.equal(controller.begin(), undefined);
  controller.reset();
  assert.deepEqual(controller.begin(), {
    schemaVersion: "1.0.0",
    kind: "playback_interrupt",
    requestId,
  });
  assert.equal(
    controller.receive({
      schemaVersion: "1.0.0",
      kind: "playback_interrupt_ack",
      requestId: "different-request",
      status: "interrupted",
    }),
    undefined,
  );
  assert.equal(
    controller.receive({
      schemaVersion: "1.0.0",
      kind: "playback_interrupt_ack",
      requestId,
      status: "idle",
    }),
    "acknowledged",
  );
  assert.equal(controller.begin(), undefined);
  controller.reset();
  const failedRequest = controller.begin();
  assert.equal(controller.fail(failedRequest.requestId), "failed");
  assert.deepEqual(states, [
    "sending",
    "rejected",
    "idle",
    "sending",
    "acknowledged",
    "idle",
    "sending",
    "failed",
  ]);
});

test("voice worker lifecycle uses the canonical session identity", async () => {
  const {
    VoiceSessionRequestError,
    dispatchVoiceSession,
    isVoiceSessionAudioReady,
    readVoiceSession,
    stopVoiceSession,
  } = await import("../lib/voice-session.ts");
  const target = {
    conversationId: "conversation-123",
    generationCreatedAt: 1734567890123,
  };
  const base = {
    schemaVersion: 1,
    sessionId: "session-123",
    conversationId: target.conversationId,
    generationCreatedAt: target.generationCreatedAt,
    revision: 1,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:01.000Z",
  };
  const readiness = {
    status: "ready",
    room: "room-123",
    workerIdentity: "worker-123",
    dispatchAccepted: true,
    roomJoined: true,
    sttReady: true,
    ttsReady: true,
    modelReady: true,
    heartbeatFresh: true,
    heartbeatAt: 1734567890999,
  };
  const calls = [];
  const fetcher = async (input, init = {}) => {
    calls.push({ path: String(input), init });
    if (input.endsWith("/dispatch")) {
      return Response.json({
        ...base,
        status: "active",
        dispatchStatus: "accepted",
      });
    }
    if (input.endsWith("/stop")) {
      return Response.json({
        ...base,
        status: "stopped",
        generationStopped: true,
      });
    }
    return Response.json({ ...base, status: "active", readiness });
  };

  await dispatchVoiceSession(target, fetcher);
  const state = await readVoiceSession(target, fetcher);
  assert.equal(isVoiceSessionAudioReady(state), true);
  await stopVoiceSession(target, fetcher);
  assert.deepEqual(
    calls.map(({ path, init }) => ({
      path,
      method: init.method ?? "GET",
      body: init.body,
    })),
    [
      {
        path: "/api/obarito/v1/voice/sessions/conversation-123/1734567890123/dispatch",
        method: "POST",
        body: undefined,
      },
      {
        path: "/api/obarito/v1/voice/sessions/conversation-123/1734567890123",
        method: "GET",
        body: undefined,
      },
      {
        path: "/api/obarito/v1/voice/sessions/conversation-123/1734567890123/stop",
        method: "POST",
        body: undefined,
      },
    ],
  );

  await assert.rejects(
    dispatchVoiceSession(target, async () =>
      Response.json(
        { error: { code: "VOICE_PROVIDER_UNAVAILABLE", type: "about:blank" } },
        { status: 503 },
      ),
    ),
    (error) =>
      error instanceof VoiceSessionRequestError &&
      error.status === 503 &&
      error.code === "VOICE_PROVIDER_UNAVAILABLE",
  );
  await assert.rejects(
    dispatchVoiceSession(target, async () =>
      Response.json({ ...base, status: "accepted" }),
    ),
    (error) =>
      error instanceof VoiceSessionRequestError &&
      error.code === "VOICE_RESPONSE_INVALID",
  );
});

test("production Knowledge proxy preserves anonymous and guest search", async () => {
  const {
    proxyKnowledgeResource,
    publicKnowledgeSearchUrl,
    resolveKnowledgeSession,
  } = await import("../lib/knowledge-gateway.ts");
  assert.equal(
    publicKnowledgeSearchUrl("cobalt & nickel", "en-US", 500),
    "/api/knowledge/v1/public/knowledge/search?q=cobalt+%26+nickel&language=en-US&limit=50",
  );
  assert.equal(
    publicKnowledgeSearchUrl("pump repair", "bn", {
      cursor: "cursor-2",
      kind: "business",
      serviceType: "plumber",
      areaServed: "Laksam",
      limit: 20,
    }),
    "/api/knowledge/v1/public/knowledge/search?q=pump+repair&language=bn&limit=20&cursor=cursor-2&kind=business&serviceType=plumber&areaServed=Laksam",
  );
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

  await proxyKnowledgeResource(
    new Request(
      "https://frontend.example/api/knowledge/v1/public/knowledge/search?q=pump&cursor=next&kind=business&serviceType=plumber&areaServed=Laksam&token=not-forwarded",
    ),
    {
      path: ["v1", "public", "knowledge", "search"],
      experienceUrl: "http://experience:3080",
      fetcher,
    },
  );
  assert.equal(
    calls[2].input,
    "http://experience:3080/api/obarito/knowledge/v1/public/knowledge/search?q=pump&cursor=next&kind=business&serviceType=plumber&areaServed=Laksam",
  );
  assert.equal(headers.get("origin"), "http://experience:3080");
  assert.equal(headers.get("authorization"), null);
});

test("private Knowledge file intake preserves multipart boundaries and bytes", async () => {
  const { proxyKnowledgeResource } =
    await import("../lib/knowledge-gateway.ts");
  const boundary = "obarito-file-boundary";
  const payload = Buffer.from(
    `--${boundary}\r\n` +
      'Content-Disposition: form-data; name="metadata"\r\n\r\n' +
      '{"entityId":"entity-1"}\r\n' +
      `--${boundary}\r\n` +
      'Content-Disposition: form-data; name="file"; filename="evidence.txt"\r\n' +
      "Content-Type: text/plain\r\n\r\n" +
      "private file bytes\r\n" +
      `--${boundary}--\r\n`,
  );
  const calls = [];
  const fetcher = async (input, init) => {
    calls.push({ input: String(input), init });
    return Response.json({ state: "pending" }, { status: 201 });
  };
  await proxyKnowledgeResource(
    new Request(
      "https://frontend.example/api/knowledge/v1/knowledge/intake/files",
      {
        method: "POST",
        headers: {
          "content-type": `multipart/form-data; boundary=${boundary}`,
          "idempotency-key": "private-file-key-0001",
          "if-match": '"1"',
        },
        body: payload,
      },
    ),
    {
      path: ["v1", "knowledge", "intake", "files"],
      session: "fixture-session-token-1234567890abcdef",
      experienceUrl: "http://experience:3080",
      fetcher,
    },
  );

  assert.equal(
    calls[0].input,
    "http://experience:3080/api/obarito/knowledge/intake/files",
  );
  const forwarded = new Headers(calls[0].init.headers);
  assert.equal(
    forwarded.get("content-type"),
    `multipart/form-data; boundary=${boundary}`,
  );
  assert.equal(forwarded.get("idempotency-key"), "private-file-key-0001");
  assert.equal(forwarded.get("if-match"), '"1"');
  assert.deepEqual(Buffer.from(calls[0].init.body), payload);
});

test("private Knowledge paths retain strict route validation", async () => {
  const { resolveKnowledgeSession, validateKnowledgePath } =
    await import("../lib/knowledge-gateway.ts");

  assert.equal(validateKnowledgePath(["v1", "entities", "private"]), true);
  assert.equal(validateKnowledgePath(["v1", "../private"]), false);
  assert.equal(validateKnowledgePath([]), false);
  let sessionLoads = 0;
  assert.equal(
    await resolveKnowledgeSession(
      ["v1", "knowledge", "contributions"],
      undefined,
      async () => {
        sessionLoads += 1;
        return undefined;
      },
    ),
    undefined,
  );
  assert.equal(sessionLoads, 1);
});

test("authenticated Knowledge mutations use the Experience adapter paths", async () => {
  const { proxyKnowledgeResource } =
    await import("../lib/knowledge-gateway.ts");
  const cases = [
    {
      path: ["v1", "knowledge", "contributions"],
      expected: "/api/obarito/knowledge/contributions",
      headers: { "idempotency-key": "fixture-idempotency-key" },
    },
    {
      path: ["v1", "knowledge", "contributions", "prepare"],
      expected: "/api/obarito/knowledge/contributions/prepare",
      headers: { "idempotency-key": "fixture-prepare-key" },
    },
    {
      path: ["v1", "knowledge", "contributions", "contribution-id", "consent"],
      expected: "/api/obarito/knowledge/contributions/contribution-id/consent",
      headers: { "idempotency-key": "fixture-consent-key" },
    },
    {
      path: ["v1", "knowledge", "revisions", "revision-id", "reviews"],
      expected: "/api/obarito/knowledge/revisions/revision-id/reviews",
      headers: {
        "idempotency-key": "fixture-review-key",
        "if-match": '"4"',
      },
    },
    {
      path: ["v1", "knowledge", "publications", "publication-id", "withdraw"],
      expected: "/api/obarito/knowledge/publications/publication-id/withdraw",
      headers: {
        "idempotency-key": "fixture-withdraw-key",
        "if-match": '"7"',
      },
    },
    {
      path: ["v1", "knowledge", "intake", "text"],
      expected: "/api/obarito/knowledge/intake/text",
      headers: {
        "idempotency-key": "fixture-correction-key",
        "if-match": '"8"',
      },
    },
    {
      path: ["v1", "knowledge", "publications", "publication-id", "withdraw"],
      expected: "/api/obarito/knowledge/publications/publication-id/withdraw",
      headers: {
        "idempotency-key": "fixture-withdraw-key",
        "if-match": '"9"',
      },
    },
  ];

  for (const fixture of cases) {
    const calls = [];
    const body = JSON.stringify({ fixture: fixture.expected });
    const response = await proxyKnowledgeResource(
      new Request(
        `https://frontend.example/api/knowledge/${fixture.path.join("/")}?language=en&ignored=secret`,
        {
          method: "POST",
          headers: {
            authorization: "Bearer client-controlled",
            cookie:
              "obarito_session=fixture-session-token-1234567890abcdef; other=ignored",
            "content-type": "application/json",
            ...fixture.headers,
            "x-client-secret": "not-forwarded",
          },
          body,
        },
      ),
      {
        path: fixture.path,
        session: "fixture-session-token-1234567890abcdef",
        experienceUrl: "http://experience:3080",
        fetcher: async (input, init) => {
          calls.push({ input: String(input), init });
          return Response.json({ ok: true });
        },
      },
    );

    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].input,
      `http://experience:3080${fixture.expected}?language=en`,
    );
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.body, body);
    const headers = new Headers(calls[0].init.headers);
    assert.equal(
      headers.get("cookie"),
      "obarito_session=fixture-session-token-1234567890abcdef",
    );
    assert.equal(
      headers.get("idempotency-key"),
      fixture.headers["idempotency-key"],
    );
    if (fixture.headers["if-match"]) {
      assert.equal(headers.get("if-match"), fixture.headers["if-match"]);
    } else {
      assert.equal(headers.get("if-match"), null);
    }
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("x-client-secret"), null);
  }
});
