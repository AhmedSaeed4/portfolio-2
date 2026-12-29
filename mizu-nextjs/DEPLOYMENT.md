# Cloudflare Pages

The frontend exports static pages. Nami runs separately on Vercel.

## Git-connected Pages project

- Project name: `mizu-studio`.
- Live frontend: `https://mizu-studio.pages.dev`.
- Production branch: `main`.
- Root directory: `mizu-nextjs`.
- Build command: `npm run build:cloudflare`.
- Output directory: `out`.
- Node version: 22 (`.node-version`).
- Build-time variable: `NEXT_PUBLIC_AGENT_URL=https://<nami-project>.vercel.app`.

For the initial frontend-only launch, set `NEXT_PUBLIC_AGENT_ENABLED=false`.
This shows a clear unavailable message, disables chat requests and keeps the
Contact tab available. When the backend is ready, set the public URL above,
change NEXT_PUBLIC_AGENT_ENABLED to `true`, and rebuild.

Use the Vercel deployment's production origin, not a preview URL.
Changing NEXT_PUBLIC_AGENT_URL requires rebuilding the frontend. Do not publish
with a localhost or LAN backend address. Never place Gemini keys in NEXT_PUBLIC
variables or frontend files.

`build:cloudflare` retains the unused source showreel in public/ but removes its
generated copy from out/: the legacy file exceeds Pages' 25 MiB asset limit.
The preparation script also checks all other generated assets against that limit.

The winter flights use silent, single-track H.264 movies with 354 frames at
24 fps. Frame 180 starts the return and must be a keyframe. The Pages build
packages the original samples as indexed fMP4 fragments in `out/axis/flight`.
Keep the index, versioned init file and all matching `.m4s` files together.
The player buffers each approach section alongside the corresponding return,
so reversing can seek in memory on hosts that serve whole files. The original
MP4 and keyframe-based return clips provide the native playback fallback.

`npm run dev` generates the same fragments locally. The fullscreen valley can
prepare the first two pairs per house (about 10 MB each) unless Data Saver is
enabled. Selecting a house cancels preloading for the other one. A cold or
slow connection may need a longer initial buffer to sustain both directions.
Run `node --test tests/axisStream.browser.cjs` with Playwright to check
mid-flight reversals at five points per route, including frame timing.

To test the double-slash entry and spin against the export, set `PAGES_URL`
to the local Pages origin and run `node --test tests/axisSpin.browser.cjs`
with Playwright available.

## Nami backend connection (Vercel)

Deploy `backend/` as its own Vercel project (root directory `backend`, no
framework preset). The `api/` entry files + `vercel.json` in that folder
carry the whole setup: one function per endpoint (`/health`, `/api/agent`,
`/api/agent/stream`), `knowledge/` bundled into the agent functions.
Dependencies come from `requirements.txt` (exported from `uv.lock`).

Store GEMINI_API_KEY and ALLOWED_ORIGINS as Vercel project env vars.
ALLOWED_ORIGINS must include the live frontend origin:
`https://mizu-studio.pages.dev`.
Multiple origins are comma-separated. Preview URLs need explicit CORS
handling; do not assume every preview hostname is automatically allowed.

Before launch, verify /health, chat streaming and the allowed-origin preflight.
Confirm the policy accurately identifies Cloudflare and Vercel as hosts.
Enable the free backend Vercel Firewall rule described in `backend/README.md`
before public chat goes live. No Redis or additional provider is required.
Check the plan's included usage in the dashboard; do not add paid features.

`build:cloudflare` generates `out/_headers` from `public/_headers`, allowing
chat connections only to the configured backend origin. It sets anti-framing,
MIME-sniffing, referrer and permissions headers. Static Next.js hydration needs
inline scripts/styles, so this CSP is not a substitute for escaping user input.
Verify the headers on the deployed Cloudflare pages after deployment.

## Verification

Run `npm run build:cloudflare` and `npx tsc --noEmit`. Serve out/ with a static
server and check direct loads of /, /work, every /work/<slug>, category routes,
/about, /privacy-policy and a nonexistent path. Check mobile menus, project
filters, assets, Gmail drafts and a real Nami reply after the backend is ready.
Run `npm test` for offline SSE, error recovery, cooldown and history-budget
regression coverage, and `npm audit` for the complete frontend dependency graph.
