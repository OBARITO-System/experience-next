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

Configure the frontend with a public streaming chat endpoint:

```bash
cp frontend/.env.example frontend/.env.local
```

Set `NEXT_PUBLIC_OBARITO_CHAT_API_URL` in `frontend/.env.local`.

## Key files

- `app/assistant.tsx` - assistant runtime and existing-backend adapter
- `components/assistant-ui/elements/thread.aui` - conversational thread UI
- `.env.example` - backend endpoint configuration
