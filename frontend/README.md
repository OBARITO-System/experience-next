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

Configure the frontend with the existing OBARITO Experience deployment:

```bash
cp frontend/.env.example frontend/.env.local
```

Set `OBARITO_EXPERIENCE_URL` to the deployed Experience origin.
Set `OBARITO_MODEL_ID` only as an optional fallback; `/api/models` is the
authoritative model catalog. The server forwards the `obarito_session`
cookie and never accepts client identity headers or shared privileged credentials.

The browser calls root-relative `/api/*` routes. The Next.js routes forward
conversation messages, platform, knowledge, and guest/session identifiers,
accept streamed text or SSE responses, and support cancellation through the
assistant runtime. Legacy `/preview-next/*` URLs redirect to the corresponding
root-relative route for rollback compatibility.

## Key files

- `app/assistant.tsx` - assistant runtime and existing-backend adapter
- `components/assistant-ui/elements/thread.aui` - conversational thread UI
- `.env.example` - backend endpoint configuration
