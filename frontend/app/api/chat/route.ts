import { NextRequest, NextResponse } from "next/server";
import { sanitizeConversationMessages } from "../../../lib/conversation-context";
import {
  abortGeneration,
  generationHeaders,
} from "../../../lib/generation-transport";

export const runtime = "nodejs";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";
const ENDPOINT = "OBARITO";
const NO_PARENT = "00000000-0000-0000-0000-000000000000";
const CONVERSATION_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type ChatPayload = {
  messages?: ChatMessage[];
  conversationId?: string;
  userMessageId?: string;
  parentMessageId?: string;
};

type ActiveSession = {
  session: string;
  refreshResponse?: Response;
};

const jsonError = (status: number, code: string) =>
  NextResponse.json({ error: { code, type: "about:blank" } }, { status });

const cookieValue = (request: NextRequest) =>
  request.cookies.get(SESSION_COOKIE)?.value;

const setCookieValues = (response: Response) => {
  if (typeof response.headers.getSetCookie === "function") {
    return response.headers.getSetCookie();
  }
  const value = response.headers.get("set-cookie");
  return value ? [value] : [];
};

const sessionTokenFromSetCookie = (upstream: Response) => {
  for (const value of setCookieValues(upstream)) {
    const pair = value.split(";")[0]?.trim();
    if (!pair?.startsWith(`${SESSION_COOKIE}=`)) continue;
    const token = pair.slice(pair.indexOf("=") + 1);
    if (/^[A-Za-z0-9._~-]{16,4096}$/.test(token)) return token;
  }
};

const copySessionCookie = (destination: NextResponse, upstream: Response) => {
  const token = sessionTokenFromSetCookie(upstream);
  if (!token) return;
  destination.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
};

const experienceUrl = (path: string) => {
  if (!EXPERIENCE_URL) return;
  try {
    return new URL(path, EXPERIENCE_URL).toString();
  } catch {
    return;
  }
};

const refresh = async (request: NextRequest, existingSession?: string) => {
  const url = experienceUrl("/api/auth/refresh");
  if (!url)
    return { ok: false as const, code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" };
  const upstream = await fetch(url, {
    method: "POST",
    headers: {
      accept: JSON_TYPE,
      "content-type": JSON_TYPE,
      ...(existingSession
        ? { cookie: `${SESSION_COOKIE}=${existingSession}` }
        : {}),
    },
    body: "{}",
    redirect: "error",
    signal: request.signal,
  });
  if (!upstream.ok) {
    let code = "PLATFORM_SESSION_REQUIRED";
    try {
      const body = (await upstream.json()) as { code?: string };
      if (typeof body.code === "string") code = body.code;
    } catch {}
    return {
      ok: false as const,
      code,
      status: upstream.status,
      upstream,
    };
  }
  const body = (await upstream.json()) as {
    token?: string;
    user?: Record<string, unknown>;
  };
  return {
    ok: true as const,
    session: sessionTokenFromSetCookie(upstream) ?? existingSession,
    user: body.user,
    upstream,
  };
};

const ensureSession = async (
  request: NextRequest,
): Promise<ActiveSession | null> => {
  const existing = cookieValue(request);
  if (existing) return { session: existing };
  const result = await refresh(request);
  if (!result.ok || !result.session) return null;
  return { session: result.session, refreshResponse: result.upstream };
};

const availableModels = async (request: NextRequest, session: string) => {
  const url = experienceUrl("/api/models");
  if (!url) return;
  const upstream = await fetch(url, {
    headers: {
      accept: JSON_TYPE,
      cookie: `${SESSION_COOKIE}=${session}`,
    },
    redirect: "error",
    signal: request.signal,
  });
  if (!upstream.ok) return;
  const body = (await upstream.json()) as Record<string, unknown>;
  const models = body.OBARITO;
  return Array.isArray(models)
    ? models.find((model): model is string => typeof model === "string")
    : undefined;
};

const lastMessageId = async (
  request: NextRequest,
  session: string,
  conversationId: string,
) => {
  const url = experienceUrl(
    `/api/messages/${encodeURIComponent(conversationId)}`,
  );
  if (!url) return;
  const target = new URL(url);
  target.searchParams.set("sortBy", "createdAt");
  target.searchParams.set("sortDirection", "desc");
  target.searchParams.set("pageSize", "1");
  const response = await fetch(target, {
    headers: generationHeaders(new URL(EXPERIENCE_URL!).origin, session),
    redirect: "error",
    signal: request.signal,
  });
  if (!response.ok) return;
  const body = (await response.json()) as
    | unknown[]
    | {
        messages?: unknown[];
        items?: unknown[];
        data?: unknown[];
      };
  const values = Array.isArray(body)
    ? body
    : (body.messages ?? body.items ?? body.data ?? []);
  const first = values.find(
    (value): value is Record<string, unknown> =>
      value !== null && typeof value === "object",
  );
  const id = first?.messageId ?? first?.id ?? first?._id;
  return typeof id === "string" && CONVERSATION_PATTERN.test(id)
    ? id
    : undefined;
};

export async function GET(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return NextResponse.json(
      {
        configured: false,
        streaming: false,
        reason: "OBARITO_EXPERIENCE_NOT_CONFIGURED",
      },
      { status: 503 },
    );
  }
  let session = cookieValue(request);
  let sessionRefresh: Awaited<ReturnType<typeof refresh>> | undefined;
  try {
    sessionRefresh = await refresh(request, session);
  } catch {
    return NextResponse.json(
      {
        configured: true,
        streaming: true,
        ready: false,
        code: "PLATFORM_UNAVAILABLE",
      },
      { status: 503 },
    );
  }
  if (!sessionRefresh.ok || !sessionRefresh.session) {
    return NextResponse.json(
      {
        configured: true,
        streaming: true,
        ready: false,
        code: sessionRefresh.code,
      },
      { status: sessionRefresh.status ?? 401 },
    );
  }
  session = sessionRefresh.session;
  let model: string | undefined;
  try {
    model = await availableModels(request, session);
  } catch {}
  const response = NextResponse.json({
    configured: true,
    streaming: true,
    ready: Boolean(model),
    model: model ?? null,
    user: sessionRefresh.user ?? null,
  });
  copySessionCookie(response, sessionRefresh.upstream);
  return response;
}

export async function POST(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return jsonError(503, "OBARITO_EXPERIENCE_NOT_CONFIGURED");
  }
  let input: ChatPayload;
  try {
    input = await request.json();
  } catch {
    return jsonError(400, "INVALID_REQUEST");
  }
  if (!Array.isArray(input.messages) || input.messages.length === 0) {
    return jsonError(400, "INVALID_REQUEST");
  }
  const messages = sanitizeConversationMessages(
    input.messages
      .filter(
        (message) =>
          message && ["system", "user", "assistant"].includes(message.role),
      )
      .map((message) => ({
        role: message.role,
        content: typeof message.content === "string" ? message.content : "",
      })),
  );
  if (
    messages.length === 0 ||
    messages.at(-1)?.role !== "user" ||
    messages.some(
      (message) => !message.content || message.content.length > 500000,
    )
  ) {
    return jsonError(400, "INVALID_REQUEST");
  }

  let active: ActiveSession | null;
  try {
    active = await ensureSession(request);
  } catch {
    return jsonError(503, "PLATFORM_UNAVAILABLE");
  }
  if (!active) return jsonError(401, "PLATFORM_SESSION_REQUIRED");

  let model: string | undefined;
  try {
    model = await availableModels(request, active.session);
  } catch {}
  model ??= process.env.OBARITO_MODEL_ID?.trim();
  if (!model) return jsonError(503, "INFERENCE_MODEL_UNAVAILABLE");

  const suppliedConversationId =
    typeof input.conversationId === "string" &&
    CONVERSATION_PATTERN.test(input.conversationId)
      ? input.conversationId
      : undefined;
  const conversationId = suppliedConversationId ?? "new";
  let parentMessageId =
    typeof input.parentMessageId === "string" &&
    CONVERSATION_PATTERN.test(input.parentMessageId)
      ? input.parentMessageId
      : undefined;
  if (conversationId === "new") {
    parentMessageId = NO_PARENT;
  } else if (!parentMessageId) {
    parentMessageId = await lastMessageId(
      request,
      active.session,
      conversationId,
    );
    if (!parentMessageId) {
      return jsonError(409, "CONVERSATION_HISTORY_UNAVAILABLE");
    }
  }

  const lastUser = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  if (!lastUser) return jsonError(400, "INVALID_REQUEST");
  const directUrl = new URL(
    "/api/obarito/v1/chat/completions",
    EXPERIENCE_URL,
  );
  let session = active.session;
  const directRequest = () =>
    fetch(directUrl, {
      method: "POST",
      headers: {
        accept: JSON_TYPE,
        "content-type": JSON_TYPE,
        cookie: `obarito_session=${session}`,
        origin: new URL(EXPERIENCE_URL).origin,
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        ...(conversationId !== "new" ? { conversationId } : {}),
      }),
      redirect: "error",
      ...(request.signal ? { signal: request.signal } : {}),
    });

  let direct: Response;
  try {
    direct = await directRequest();
  } catch {
    return request.signal.aborted
      ? new NextResponse(null, { status: 499 })
      : jsonError(503, "INFERENCE_UNAVAILABLE");
  }

  if (direct.status === 401 || direct.status === 403) {
    let refreshed;
    try {
      refreshed = await refresh(request, active.session);
    } catch {
      return jsonError(503, "PLATFORM_UNAVAILABLE");
    }
    if (!refreshed.ok || !refreshed.session) {
      return jsonError(
        refreshed.status ?? 401,
        refreshed.code ?? "PLATFORM_SESSION_REQUIRED",
      );
    }
    active = {
      session: refreshed.session,
      refreshResponse: refreshed.upstream,
    };
    session = refreshed.session;
    try {
      direct = await directRequest();
    } catch {
      return request.signal.aborted
        ? new NextResponse(null, { status: 499 })
        : jsonError(503, "INFERENCE_UNAVAILABLE");
    }
  }

  if (!direct.ok) {
    const body = await direct.json().catch(() => undefined);
    return jsonError(
      direct.status,
      typeof body?.error?.code === "string"
        ? body.error.code
        : typeof body?.code === "string"
          ? body.code
          : "INFERENCE_UNAVAILABLE",
    );
  }

  const result = await direct.json().catch(() => undefined);
  if (!result || typeof result !== "object") {
    return jsonError(502, "INFERENCE_RESPONSE_INVALID");
  }

  const canonicalConversationId =
    conversationId === "new" ? crypto.randomUUID() : conversationId;
  const generationCreatedAt = Date.now();
  const responseMessageId = crypto.randomUUID();
  const streamId = crypto.randomUUID();
  const marker = Buffer.from(JSON.stringify(result)).toString("base64url");
  const payload = JSON.stringify({
    final: true,
    responseMessage: {
      messageId: responseMessageId,
      conversationId: canonicalConversationId,
      parentMessageId: parentMessageId ?? NO_PARENT,
      isCreatedByUser: false,
      sender: "OBARITO",
      content: [
        {
          type: "text",
          text: `\n\n<!--OBARITO_RESULT:${marker}-->`,
        },
      ],
    },
  });
  const response = new NextResponse(`data: ${payload}\n\ndata: [DONE]\n\n`, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      "x-obarito-conversation-id": canonicalConversationId,
      "x-obarito-stream-id": streamId,
      "x-obarito-generation-created-at": String(generationCreatedAt),
      "x-obarito-response-message-id": responseMessageId,
    },
  });
  if (active.refreshResponse)
    copySessionCookie(response, active.refreshResponse);
  copySessionCookie(response, direct);
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return jsonError(503, "OBARITO_EXPERIENCE_NOT_CONFIGURED");
  }
  let body: {
    streamId?: string;
    conversationId?: string;
    generationCreatedAt?: number;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_REQUEST");
  }
  if (
    typeof body.streamId !== "string" ||
    !CONVERSATION_PATTERN.test(body.streamId) ||
    typeof body.conversationId !== "string" ||
    !CONVERSATION_PATTERN.test(body.conversationId) ||
    typeof body.generationCreatedAt !== "number" ||
    !Number.isSafeInteger(body.generationCreatedAt) ||
    body.generationCreatedAt < 0
  ) {
    return jsonError(400, "INVALID_REQUEST");
  }
  let active: ActiveSession | null;
  try {
    active = await ensureSession(request);
  } catch {
    return jsonError(503, "PLATFORM_UNAVAILABLE");
  }
  if (!active) return jsonError(401, "PLATFORM_SESSION_REQUIRED");
  let upstream = await abortGeneration(fetch, {
    origin: new URL(EXPERIENCE_URL).origin,
    session: active.session,
    streamId: body.streamId,
    conversationId: body.conversationId,
    generationCreatedAt: body.generationCreatedAt,
  }).catch(() => undefined);
  if (!upstream) return jsonError(503, "INFERENCE_UNAVAILABLE");
  if (upstream.status === 401 || upstream.status === 403) {
    const refreshed = await refresh(request, active.session).catch(
      () => undefined,
    );
    if (!refreshed?.ok || !refreshed.session) {
      return jsonError(401, "PLATFORM_SESSION_REQUIRED");
    }
    active = {
      session: refreshed.session,
      refreshResponse: refreshed.upstream,
    };
    upstream = await abortGeneration(fetch, {
      origin: new URL(EXPERIENCE_URL).origin,
      session: active.session,
      streamId: body.streamId,
      conversationId: body.conversationId,
      generationCreatedAt: body.generationCreatedAt,
    }).catch(() => undefined);
    if (!upstream) return jsonError(503, "INFERENCE_UNAVAILABLE");
  }
  const text = await upstream.text();
  const response = new NextResponse(text, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? JSON_TYPE,
    },
  });
  if (active.refreshResponse)
    copySessionCookie(response, active.refreshResponse);
  copySessionCookie(response, upstream);
  return response;
}
