import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const CHAT_API_URL =
  process.env.OBARITO_CHAT_API_URL ??
  process.env.NEXT_PUBLIC_OBARITO_CHAT_API_URL;
const GUEST_SESSION_URL = process.env.OBARITO_GUEST_SESSION_URL;
const SESSION_COOKIE = "obarito-session";

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

const jsonError = (status: number, message: string) =>
  NextResponse.json({ error: message }, { status });

const extractText = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of ["text", "content", "output", "response", "delta"]) {
    if (typeof record[key] === "string") return record[key];
  }
  if (record.choices && Array.isArray(record.choices)) {
    const choice = record.choices[0] as Record<string, unknown> | undefined;
    const message = choice?.message as Record<string, unknown> | undefined;
    const delta = choice?.delta as Record<string, unknown> | undefined;
    return (
      extractText(delta?.content) ||
      extractText(message?.content) ||
      extractText(choice?.text)
    );
  }
  if (Array.isArray(record.content)) {
    return record.content
      .map((part) =>
        typeof part === "string"
          ? part
          : extractText(part as Record<string, unknown>),
      )
      .join("");
  }
  return "";
};

const normalizeStream = (body: ReadableStream<Uint8Array>) => {
  const decoder = new TextDecoder();
  let buffer = "";
  let sawSse = false;
  let plainText = "";

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const reader = body.getReader();

      const flushText = (text: string) => {
        if (text) controller.enqueue(encoder.encode(text));
      };

      const processLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        if (trimmed.startsWith("data:")) {
          sawSse = true;
          const data = trimmed.slice(5).trim();
          if (!data || data === "[DONE]") return;
          try {
            flushText(extractText(JSON.parse(data)));
          } catch {
            flushText(data);
          }
          return;
        }
        if (!trimmed.startsWith(":") && !trimmed.startsWith("event:")) {
          plainText += `${line}\n`;
        }
      };

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const line of lines) processLine(line);
        }
        buffer += decoder.decode();
        if (buffer) processLine(buffer);

        if (!sawSse && buffer) {
          try {
            const jsonText = extractText(JSON.parse(plainText));
            flushText(jsonText || plainText);
          } catch {
            flushText(plainText);
          }
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
};

const authHeaders = () => {
  const headers = new Headers({
    accept: "application/json, text/event-stream",
  });
  const apiKey =
    process.env.OBARITO_API_KEY ??
    process.env.OBARITO_BEARER_TOKEN ??
    process.env.OBARITO_API_TOKEN;
  if (apiKey) {
    headers.set(
      process.env.OBARITO_AUTH_HEADER ?? "Authorization",
      process.env.OBARITO_AUTH_HEADER?.toLowerCase() === "x-api-key"
        ? apiKey
        : `Bearer ${apiKey}`,
    );
  }
  return headers;
};

const getSessionId = async (
  request: NextRequest,
  conversationId: string | undefined,
) => {
  const existing = request.cookies.get(SESSION_COOKIE)?.value;
  if (existing) return existing;
  if (!GUEST_SESSION_URL) return conversationId;
  if (!CHAT_API_URL) return conversationId;

  const response = await fetch(GUEST_SESSION_URL, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ guest: true, conversationId }),
    signal: request.signal,
  });
  if (!response.ok) {
    throw new Error(`OBARITO guest session error: ${response.status}`);
  }

  const data = await response.json();
  const record = data as Record<string, unknown>;
  const id =
    record.sessionId ??
    record.session_id ??
    record.conversationId ??
    record.conversation_id ??
    record.id;
  return typeof id === "string" ? id : conversationId;
};

export async function GET() {
  return NextResponse.json({
    configured: Boolean(CHAT_API_URL),
    streaming: Boolean(CHAT_API_URL),
  });
}

export async function POST(request: NextRequest) {
  if (!CHAT_API_URL) {
    return jsonError(
      503,
      "OBARITO Intelligence is not configured. Set OBARITO_CHAT_API_URL on the deployment.",
    );
  }

  let payload: { messages?: ChatMessage[]; conversationId?: string };
  try {
    payload = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON request.");
  }

  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    return jsonError(400, "At least one message is required.");
  }

  let sessionId: string | undefined;
  try {
    sessionId = await getSessionId(request, payload.conversationId);
  } catch (error) {
    return jsonError(
      502,
      error instanceof Error ? error.message : "Guest session creation failed.",
    );
  }

  const headers = authHeaders();
  headers.set("content-type", "application/json");
  const sessionHeader = process.env.OBARITO_SESSION_HEADER ?? "X-Session-ID";
  if (sessionId) headers.set(sessionHeader, sessionId);
  if (payload.conversationId) {
    headers.set("X-Conversation-ID", payload.conversationId);
  }

  let upstream: Response;
  try {
    upstream = await fetch(CHAT_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: payload.messages,
        conversationId: payload.conversationId,
        sessionId,
        guest: true,
        stream: true,
      }),
      signal: request.signal,
    });
  } catch (error) {
    if (request.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }
    return jsonError(
      502,
      error instanceof Error
        ? `OBARITO Intelligence connection failed: ${error.message}`
        : "OBARITO Intelligence connection failed.",
    );
  }

  if (!upstream.ok) {
    const detail = await upstream.text();
    return jsonError(
      upstream.status,
      detail
        ? `OBARITO Intelligence error: ${detail.slice(0, 500)}`
        : `OBARITO Intelligence error: ${upstream.status}`,
    );
  }
  if (!upstream.body) {
    return jsonError(502, "OBARITO Intelligence returned no response stream.");
  }

  const response = new NextResponse(normalizeStream(upstream.body), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
  if (sessionId) {
    response.cookies.set(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  }
  return response;
}
