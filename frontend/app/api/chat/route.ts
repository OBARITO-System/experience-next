import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

const jsonError = (status: number, code: string, detail?: string) =>
  NextResponse.json(
    { error: { code, type: "about:blank", ...(detail ? { detail } : {}) } },
    { status },
  );

const cookieValue = (request: NextRequest) =>
  request.cookies.get(SESSION_COOKIE)?.value;

const setCookieValues = (response: Response) => {
  if (typeof response.headers.getSetCookie === "function") {
    return response.headers.getSetCookie();
  }
  const value = response.headers.get("set-cookie");
  return value ? [value] : [];
};

const copySessionCookie = (destination: NextResponse, upstream: Response) => {
  for (const value of setCookieValues(upstream)) {
    const pair = value.split(";")[0]?.trim();
    if (!pair?.startsWith(`${SESSION_COOKIE}=`) || !pair.includes("="))
      continue;
    const token = pair.slice(pair.indexOf("=") + 1);
    if (!/^[A-Za-z0-9._~-]{16,4096}$/.test(token)) continue;
    destination.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
};

const sessionTokenFromSetCookie = (upstream: Response) => {
  for (const value of setCookieValues(upstream)) {
    const pair = value.split(";")[0]?.trim();
    if (!pair?.startsWith(`${SESSION_COOKIE}=`)) continue;
    const token = pair.slice(pair.indexOf("=") + 1);
    if (/^[A-Za-z0-9._~-]{16,4096}$/.test(token)) return token;
  }
  return undefined;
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
  if (!url) return { ok: false, code: "OBARITO_EXPERIENCE_NOT_CONFIGURED" };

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
    return { ok: false, code, status: upstream.status, upstream };
  }
  const body = (await upstream.json()) as {
    token?: string;
    user?: Record<string, unknown>;
  };
  return {
    ok: true,
    session: sessionTokenFromSetCookie(upstream) ?? existingSession,
    user: body.user,
    upstream,
  };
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
  if (Array.isArray(models)) {
    return models.find((model): model is string => typeof model === "string");
  }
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

  let existingSession = cookieValue(request);
  let sessionRefresh: Awaited<ReturnType<typeof refresh>>;
  try {
    sessionRefresh = await refresh(request, existingSession);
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

  existingSession = sessionRefresh.session;
  let model: string | undefined;
  try {
    model = await availableModels(request, existingSession);
  } catch {}
  const response = NextResponse.json({
    configured: true,
    streaming: true,
    ready: Boolean(model),
    model: model ?? null,
  });
  copySessionCookie(response, sessionRefresh.upstream);
  return response;
}

export async function POST(request: NextRequest) {
  if (!EXPERIENCE_URL) {
    return jsonError(
      503,
      "OBARITO_EXPERIENCE_NOT_CONFIGURED",
      "Set OBARITO_EXPERIENCE_URL on the deployment.",
    );
  }

  let payload: { messages?: ChatMessage[]; conversationId?: string };
  try {
    payload = await request.json();
  } catch {
    return jsonError(400, "INVALID_REQUEST");
  }
  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    return jsonError(400, "INVALID_REQUEST");
  }

  let session = cookieValue(request);
  let refreshResponse: Response | undefined;
  if (!session) {
    let refreshed;
    try {
      refreshed = await refresh(request);
    } catch {
      return jsonError(503, "PLATFORM_UNAVAILABLE");
    }
    if (!refreshed.ok || !refreshed.session) {
      return jsonError(
        typeof refreshed.status === "number" ? refreshed.status : 401,
        typeof refreshed.code === "string"
          ? refreshed.code
          : "PLATFORM_SESSION_REQUIRED",
      );
    }
    session = refreshed.session;
    refreshResponse = refreshed.upstream;
  }
  if (!session) {
    return jsonError(401, "PLATFORM_SESSION_REQUIRED");
  }
  let activeSession: string = session;

  let model: string | undefined;
  try {
    model = await availableModels(request, activeSession);
  } catch {}
  model ??= process.env.OBARITO_MODEL_ID?.trim();
  if (!model) {
    return jsonError(503, "INFERENCE_MODEL_UNAVAILABLE");
  }

  const chatUrl = experienceUrl("/api/obarito/v1/chat/completions");
  if (!chatUrl) {
    return jsonError(503, "OBARITO_EXPERIENCE_NOT_CONFIGURED");
  }

  const chat = async () =>
    fetch(chatUrl, {
      method: "POST",
      headers: {
        accept: "text/event-stream",
        "content-type": JSON_TYPE,
        cookie: `${SESSION_COOKIE}=${activeSession}`,
        origin: new URL(EXPERIENCE_URL).origin,
      },
      body: JSON.stringify({
        model,
        messages: payload.messages,
        max_tokens: 4096,
        stream: true,
      }),
      redirect: "error",
      signal: request.signal,
    });

  let upstream: Response;
  try {
    upstream = await chat();
  } catch (error) {
    if (request.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }
    return jsonError(503, "INFERENCE_UNAVAILABLE", String(error));
  }

  if (upstream.status === 401 || upstream.status === 403) {
    let refreshed;
    try {
      refreshed = await refresh(request, activeSession);
    } catch {
      return jsonError(503, "PLATFORM_UNAVAILABLE");
    }
    if (!refreshed.ok || !refreshed.session) {
      return jsonError(
        typeof refreshed.status === "number" ? refreshed.status : 401,
        typeof refreshed.code === "string"
          ? refreshed.code
          : "PLATFORM_SESSION_REQUIRED",
      );
    }
    activeSession = refreshed.session;
    refreshResponse = refreshed.upstream;
    try {
      upstream = await chat();
    } catch {
      return jsonError(503, "INFERENCE_UNAVAILABLE");
    }
  }

  if (!upstream.ok) {
    const detail = await upstream.text();
    let code = "INFERENCE_UNAVAILABLE";
    try {
      const body = JSON.parse(detail) as {
        code?: string;
        error?: { code?: string };
      };
      code = body.error?.code ?? body.code ?? code;
    } catch {}
    return jsonError(upstream.status, code, detail.slice(0, 500));
  }
  if (!upstream.body) {
    return jsonError(502, "INFERENCE_RESPONSE_INVALID");
  }

  const response = new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "content-type":
        upstream.headers.get("content-type") ?? "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
  if (refreshResponse) copySessionCookie(response, refreshResponse);
  for (const value of setCookieValues(upstream)) {
    if (value.startsWith(`${SESSION_COOKIE}=`)) {
      const pair = value.split(";")[0]?.trim();
      const token = pair?.slice(pair.indexOf("=") + 1);
      if (token && /^[A-Za-z0-9._~-]{16,4096}$/.test(token)) {
        response.cookies.set(SESSION_COOKIE, token, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 30,
        });
      }
    }
  }
  return response;
}
