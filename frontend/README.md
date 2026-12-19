# OBARITO experience-next

Independent conversational frontend foundation based on the upstream
[assistant-ui](https://github.com/assistant-ui/assistant-ui) minimal starter.

This application intentionally contains no backend implementation and no
production deployment configuration. It sends chat messages to an existing
OBARITO backend API selected through environment configuration.

## Getting started

From the repository root:

```bash
pnpm install
pnpm --filter experience-next dev
```

Configure the frontend with the existing server-side streaming chat endpoint:

```bash
cp frontend/.env.example frontend/.env.local
```

Set `OBARITO_CHAT_API_URL` in `frontend/.env.local`. If the OBARITO
deployment provides a guest-session endpoint, set
`OBARITO_GUEST_SESSION_URL` too. Optional `OBARITO_API_KEY`,
`OBARITO_AUTH_HEADER`, and `OBARITO_SESSION_HEADER` configure the existing
authorized API boundary without exposing credentials to browser code.

The browser calls only `/api/chat`. The Next.js route forwards conversation
messages and guest/session identifiers, accepts streamed text or SSE responses,
and supports cancellation through the assistant runtime.

## Key files

- `app/assistant.tsx` - assistant runtime and existing-backend adapter
- `components/assistant-ui/elements/thread.aui` - conversational thread UI
- `.env.example` - backend endpoint configuration
