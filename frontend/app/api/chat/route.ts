import { NextRequest, NextResponse } from "next/server";
import { sanitizeConversationMessages } from "../../../lib/conversation-context";
import { shouldFallbackToNonStreaming } from "../../../lib/chat-fallback";

export const runtime = "nodejs";

const EXPERIENCE_URL =
  process.env.OBARITO_EXPERIENCE_URL ?? process.env.OBARITO_EXPERIENCE_ORIGIN;
const SESSION_COOKIE = "obarito_session";
const JSON_TYPE = "application/json";

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content?: string;
  text?: string;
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

const titleFrom = (messages: ChatMessage[]) => {
  const text = [...messages]
    .reverse()
    .find((message) => message.role === "user")?.content;
  if (!text) return "New conversation";
  return text.trim().replace(/\s+/g, " ").slice(0, 80);
};

const decodeObaritoMarker = (content: string) => {
  const match = content.match(/<!--OBARITO_RESULT:([A-Za-z0-9_-]+)-->/);
  if (!match) return content;
  try {
    const padded = match[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(match[1].length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const result = JSON.parse(new TextDecoder().decode(bytes)) as {
      content?: unknown;
      citations?: unknown;
    };
    const text =
      typeof result.content === "string"
        ? result.content
        : JSON.stringify(result.content);
    return content.replace(match[0], text);
  } catch {
    return content.replace(/<!--OBARITO_RESULT:[^>]*-->/g, "");
  }
};

const visibleStreamText = (raw: string) => {
  let text = "";
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) {
      if (trimmed) text += `${line}\n`;
      continue;
    }
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const payload = JSON.parse(data) as {
        choices?: Array<{
          delta?: { content?: unknown };
          message?: { content?: unknown };
          text?: unknown;
        }>;
      };
      const choice = payload.choices?.[0];
      text +=
        (typeof choice?.delta?.content === "string"
          ? choice.delta.content
          : "") ||
        (typeof choice?.message?.content === "string"
          ? choice.message.content
          : "") ||
        (typeof choice?.text === "string" ? choice.text : "");
    } catch {
      text += data;
    }
  }
  return decodeObaritoMarker(text.trim());
};

const saveConversationMessage = async ({
  request,
  session,
  conversationId,
  message,
  model,
  messageId,
  parentMessageId,
}: {
  request: NextRequest;
  session: string;
  conversationId: string;
  message: ChatMessage;
  model: string;
  messageId: string;
  parentMessageId: string;
}) => {
  const url = experienceUrl(
    `/api/messages/${encodeURIComponent(conversationId)}`,
  );
  if (!url) return;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      accept: JSON_TYPE,
      "content-type": JSON_TYPE,
      cookie: `${SESSION_COOKIE}=${session}`,
      origin: new URL(url).origin,
    },
    body: JSON.stringify({
      conversationId,
      messageId,
      parentMessageId,
      text: message.content,
      sender: message.role === "user" ? "User" : "OBARITO",
      isCreatedByUser: message.role === "user",
      role: message.role,
      endpoint: "OBARITO",
      model,
    }),
    redirect: "error",
    signal: request.signal,
  }).catch((error) => {
    console.error(
      "[OBARITO] conversation message persistence failed",
      error instanceof Error ? error.name : "unknown",
    );
    return undefined;
  });
  return Boolean(response?.ok);
};

const saveConversationTitle = async ({
  request,
  session,
  conversationId,
  title,
}: {
  request: NextRequest;
  session: string;
  conversationId: string;
  title: string;
}) => {
  const url = experienceUrl("/api/convos/update");
  if (!url) return;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      accept: JSON_TYPE,
      "content-type": JSON_TYPE,
      cookie: `${SESSION_COOKIE}=${session}`,
      origin: new URL(url).origin,
    },
    body: JSON.stringify({ conversationId, title }),
    redirect: "error",
    signal: request.signal,
  }).catch((error) => {
    console.error(
      "[OBARITO] conversation title persistence failed",
      error instanceof Error ? error.name : "unknown",
    );
    return undefined;
  });
  return Boolean(response?.ok);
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
    user: sessionRefresh.user ?? null,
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
  payload.messages = sanitizeConversationMessages(
    payload.messages
      .filter(
        (message) =>
          message && ["system", "user", "assistant"].includes(message.role),
      )
      .map((message) => ({
        role: message.role,
        content:
          typeof message.content === "string"
            ? message.content
            : typeof message.text === "string"
              ? message.text
              : "",
      })),
  );
  if (
    payload.messages.length === 0 ||
    payload.messages.at(-1)?.role !== "user" ||
    payload.messages.some(
      (message) => !message.content || message.content.length > 500000,
    )
  ) {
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
  const conversationId =
    typeof payload.conversationId === "string" &&
    /^[A-Za-z0-9._:-]{1,128}$/.test(payload.conversationId)
      ? payload.conversationId
      : undefined;
  const lastUser = [...payload.messages]
    .reverse()
    .find((message) => message.role === "user");
  const userMessageId = crypto.randomUUID();
  let persistenceStatus = "none";
  if (conversationId && lastUser) {
    const userPersisted = await saveConversationMessage({
      request,
      session: activeSession,
      conversationId,
      message: lastUser,
      model,
      messageId: userMessageId,
      parentMessageId: "00000000-0000-0000-0000-000000000000",
    });
    const titlePersisted = await saveConversationTitle({
      request,
      session: activeSession,
      conversationId,
      title: titleFrom(payload.messages),
    });
    persistenceStatus =
      userPersisted && titlePersisted
        ? "partial"
        : userPersisted
          ? "partial"
          : "failed";
  }

  const chat = async (stream: boolean) =>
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
        max_tokens: 512,
        stream,
      }),
      redirect: "error",
      signal: request.signal,
    });

  let upstream: Response;
  try {
    upstream = await chat(true);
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
      upstream = await chat(true);
    } catch {
      return jsonError(503, "INFERENCE_UNAVAILABLE");
    }
  }

  if (!upstream.ok) {
    const detail = await upstream.text();
    let code = "";
    try {
      const body = JSON.parse(detail) as {
        code?: string;
        error?: { code?: string };
      };
      code = body.error?.code ?? body.code ?? "";
    } catch {}
    if (shouldFallbackToNonStreaming(upstream.status, code)) {
      try {
        upstream = await chat(false);
      } catch {
        return jsonError(503, "INFERENCE_UNAVAILABLE");
      }
      if (!upstream.ok) {
        const fallbackDetail = await upstream.text();
        let fallbackCode = "INFERENCE_UNAVAILABLE";
        try {
          const fallbackBody = JSON.parse(fallbackDetail) as {
            code?: string;
            error?: { code?: string };
          };
          fallbackCode =
            fallbackBody.error?.code ?? fallbackBody.code ?? fallbackCode;
        } catch {}
        return jsonError(
          upstream.status,
          fallbackCode,
          fallbackDetail.slice(0, 500),
        );
      }
    } else {
      let originalCode = "INFERENCE_UNAVAILABLE";
      originalCode = code || originalCode;
      return jsonError(upstream.status, originalCode, detail.slice(0, 500));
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
  if (
    upstream.headers
      .get("content-type")
      ?.toLowerCase()
      .includes("application/json")
  ) {
    try {
      const completion = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content =
        typeof completion.choices?.[0]?.message?.content === "string"
          ? completion.choices[0].message.content
          : "";
      if (conversationId && lastUser) {
        const assistantPersisted = await saveConversationMessage({
          request,
          session: activeSession,
          conversationId,
          message: { role: "assistant", content: visibleStreamText(content) },
          model,
          messageId: crypto.randomUUID(),
          parentMessageId: userMessageId,
        });
        if (assistantPersisted) persistenceStatus = "complete";
      }
      const response = new NextResponse(content, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          "x-obarito-persistence": persistenceStatus,
        },
      });
      if (refreshResponse) copySessionCookie(response, refreshResponse);
      return response;
    } catch {
      return jsonError(502, "INFERENCE_RESPONSE_INVALID");
    }
  }

  let rawStream = "";
  const streamDecoder = new TextDecoder();
  const persistedBody =
    conversationId && lastUser
      ? upstream.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              rawStream += streamDecoder.decode(chunk, { stream: true });
              controller.enqueue(chunk);
            },
            async flush() {
              rawStream += streamDecoder.decode();
              const assistantPersisted = await saveConversationMessage({
                request,
                session: activeSession,
                conversationId,
                message: {
                  role: "assistant",
                  content: visibleStreamText(rawStream),
                },
                model,
                messageId: crypto.randomUUID(),
                parentMessageId: userMessageId,
              });
              if (assistantPersisted) persistenceStatus = "complete";
            },
          }),
        )
      : upstream.body;

  const response = new NextResponse(persistedBody, {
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
