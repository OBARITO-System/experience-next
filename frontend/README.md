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

LiveKit voice credentials are requested with
`POST /api/platform/voice/token`. The Platform owns the token and server
credentials; its authenticated response must contain `{ url, token }`.
Experience-next forwards only the `obarito_session` cookie, then uses
`livekit-client` for microphone, transcript, remote-audio, listening, speaking,
mute, and stop state.

The Knowledge services panel and `/search` page support reviewed structured
business profiles, separate publication consent, exact-path correction and
withdrawal.

The independent `/maps` route uses the same guest public Search contract and
does not depend on generative inference. Open `/maps` for live Search, or
`/maps?demo=1&q=pump` for the explicitly fictional local fixture. The map uses
Leaflet (BSD-2-Clause) as an interactive coordinate renderer and does not load a
public tile, geocoding, or routing service by default. An approved deployment
can supply those providers behind the isolated interfaces in `lib/maps`;
straight-line distance is never presented as travel distance or ETA.

Map points are created only from the bounded public `geo` value returned with a
reviewed `LocalBusiness` profile. The optional additive
`geo.publicVisibility` and `geo.publicPrecision` fields identify an explicitly
public precise point; explicitly public points without precision remain
approximate, while coordinate-bearing private, unknown, or missing visibility
is rejected. These fields are output-only projections, not contribution or
base-location inputs. A malformed projection is rejected instead of being
silently hidden.
Approximate, region, remote,
multiple-coverage, and private locations remain distinct. Business verification
and location accuracy are displayed as separate facts. Business registration
drafts are restored for the current browser session without writing private
draft content to long-term local storage.

## Key files

- `app/assistant.tsx` - assistant runtime and existing-backend adapter
- `components/assistant-ui/elements/thread.aui` - conversational thread UI
- `lib/livekit-voice-adapter.ts` - LiveKit voice transport and audio lifecycle
- `app/maps` - independent public geographic Search and location presentation
- `lib/maps` - geographic model, providers, fixtures, filtering, and indexing
- `components/maps/map-canvas.tsx` - Leaflet coordinate renderer and controls
- `components/public-knowledge-map.tsx` - privacy-bounded public result map
- `.env.example` - backend endpoint configuration
