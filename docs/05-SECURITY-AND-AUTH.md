# Security and Authentication

This page documents how Meowstik authenticates users and devices, what it trusts, and
where the boundaries are. It describes the code as it is. Several gaps are listed under
[Known gaps](#known-gaps). Until they are closed, run Meowstik on a trusted machine or
network and do not expose the server to the public internet.

## Summary

| Surface | Authentication today | Source |
|---------|----------------------|--------|
| Web UI sign-in | Google OAuth 2.0 through Passport | `server/googleAuth.ts` |
| Session cookie | express-session with a file store, `httpOnly`, `sameSite=lax` | `server/googleAuth.ts:28-49` |
| Most `/api` routes | No route-level check. A global middleware only annotates the request. | `server/routes.ts:180` |
| Gated routes | `isAuthenticated` on 4 route modules and `/api/auth/user` | see [Route gating](#route-gating) |
| Development bypass | `HOME_DEV_MODE=true` signs requests in as a development user | `server/routes/middleware.ts:195-210` |
| Extension HTTP actions | `X-Extension-Token` header or `token` body field | `server/routes/extension.ts:81-89` |
| Extension WebSocket | **None** | `server/websocket-extension.ts:18-30` |
| Twilio webhooks | Signature helper exists but is **not called** | `server/integrations/twilio.ts:255-264` |
| Twilio media WebSocket | **None** | `server/websocket-twilio.ts` |

## Google OAuth

Routes (mounted under `/api/auth`):

- `GET /api/auth/google` starts the flow (`server/googleAuth.ts:193-202`).
- `GET /api/auth/google/callback` completes it. Success redirects to `/`, and failure redirects to `/login`.

Setup:

- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` must both be set. Without them, Passport is initialised but the Google strategy is not registered, and the server logs a warning (`server/googleAuth.ts:124`).
- The callback URL is `GOOGLE_REDIRECT_URI` when set. Otherwise it is built from `HOST` (default `localhost:5000`) and the protocol: `https` when `NODE_ENV=production`, and `http` otherwise (`server/googleAuth.ts:129-134`).

Scopes requested by the integration (`server/integrations/google-auth.ts:13-25`) cover
Gmail (read and send), Calendar, Drive, Docs, Sheets, Tasks, Contacts, and Cloud Platform.
Grant only what you need, and review the list before you deploy.

OAuth tokens are cached in memory and persisted in the application database under a single
default record (`server/integrations/google-auth.ts:92-108`, `163-175`). Anyone who can read
`data/meowstik.db` can read those tokens. Protect the file accordingly. `data/` is
git-ignored.

## Sessions

`server/googleAuth.ts:28-49` configures:

| Setting | Value |
|---------|-------|
| Secret | `SESSION_SECRET`, **falling back to `meowstik-dev-secret-change-in-production`** |
| Store | `FileStore` in `./sessions` (git-ignored), with TTL `SESSION_TTL_SECONDS` |
| Cookie | `httpOnly: true`, `sameSite: "lax"`, `secure` only when `NODE_ENV=production`, `maxAge` equal to the session TTL |
| Trust proxy | express-session `proxy` option is `true` when `NODE_ENV=production` |
| Save behaviour | `resave: false`, `saveUninitialized: false` |

The default secret is public because it is in the source. Always set `SESSION_SECRET` in
any environment other than a laptop.

## Development bypass

`HOME_DEV_MODE=true` makes `checkAuthStatus` treat requests with no signed-in user as a
development user (`server/routes/middleware.ts:195-210`, `server/homeDevAuth.ts:20-25`). The
user email comes from `HOME_DEV_EMAIL`, which has a built-in default. Do not set
`HOME_DEV_MODE` anywhere the server can be reached by others.

## Route gating

Authentication is applied per route, not globally.

- `checkAuthStatus` runs on every request (`server/routes.ts:180`) and sets `isAuthenticated` for later handlers. It does not reject anything.
- The chat handler uses that flag to choose the tool set. Signed-in users get the full set. Guests get the limited `guestToolDeclarations` set (`server/gemini-tools-guest.ts:144-156`, used at `server/routes.ts:766`).
- Only four route modules call `isAuthenticated`: `server/routes/diag.ts`, `google-auth.ts`, `middleware.ts`, and `orchestrator.ts`. `GET /api/auth/user` also uses it (`server/routes.ts:183`). The worker-log endpoint `GET /api/orchestrator/logs` is one of these.
- Other routes, including chat (`/api/chats`), the documentation reader, and the extension and Twilio endpoints, do not check identity.

Rate limiting applies to the worker-log endpoint and the prompt composer reads and writes
(`server/routes/orchestrator.ts:23`, `server/routes/prompt-composer.ts:53,62`). There is no
global rate limiter.

## Chrome extension

The extension has two channels:

1. **Extension token flow.** `POST /api/extension/register` issues a token held in memory
   (`server/routes/extension.ts:24`, `65`). `POST /api/extension/action` requires the token
   in `X-Extension-Token` or the body field `token` (`server/routes/extension.ts:81-94`).
   A token expires after one hour without use (`server/routes/extension.ts:30-38`) and is lost on restart.
2. **WebSocket control channel.** `/api/extension/connect` accepts any WebSocket upgrade
   (`server/websocket-extension.ts:18-30`). It does not check a token, a pairing code, or the
   `Origin` header.

Other extension HTTP routes (`/connect`, `/chat`, `/screenshot`, `/content`, `/context`)
do not use the token middleware (`server/routes/extension.ts:443-599`, `608`).

CORS for these routes allows `chrome-extension://` and `moz-extension://` origins. Requests
with no `Origin` header get `Access-Control-Allow-Origin: *` (`server/routes/extension.ts:44-59`).
Any local program can therefore call these endpoints without a token.

## Twilio

- `validateWebhookSignature` in `server/integrations/twilio.ts:255-264` wraps Twilio's
  `validateRequest`. No route handler calls it. The voice, status, recording, SMS, and
  owner-leg handlers in `server/routes/twilio.ts` accept unsigned requests.
- Caller identity is taken from the `From` field of the request. Owner-mode is granted when
  that number equals `OWNER_PHONE_NUMBER` (`server/routes/twilio.ts:72-75`,
  `server/websocket-twilio.ts:339-342`). Caller ID can be forged, so this is not an authentication check.
- `WS /streams/twilio` accepts upgrades without authentication. Owner status is inferred from
  the `fromNumber` field in the stream's start event.

Enable signature checks before you point a Twilio number at a deployed server.

## Command execution and file access

These are the places where the server runs commands or touches the file system:

| Location | What runs | Boundary |
|----------|-----------|----------|
| `server/routes/playwright.ts:16` | `execSync("which chromium")` | Fixed command |
| `server/routes/python.ts:52-55` | `python3` on a generated script | Working directory is `process.cwd()`. Timeout 30 seconds. |
| `server/services/ssh-service.ts:459` | `bash -c <command>` on a remote session | Command text is passed through; no allowlist was found |
| `server/websocket-terminal.ts` | Interactive PTY through `node-pty` | Session-level; no allowlist was found |
| `server/services/desktop-service.ts:186` | `exec(action.app)` for desktop actions | Caller-controlled app name |
| `server/services/tool-dispatcher.ts` | Tools `terminal`, `file_get`, `file_put`, `db_*` | Tool calls come from model output |

No general allowlist exists for shell commands. Any caller who reaches these endpoints
can run arbitrary commands as the server user. This is the main reason to keep the server
on a trusted network.

File paths:

- `server/routes/prompt-composer.ts:29-40` restricts prompt file access to an explicit identifier-to-file allowlist.
- `GET /api/documentation/*` (`server/routes.ts:2215-2239`) accepts only `.md` names and resolves them under `docs/`. Its traversal check is `resolvedPath.startsWith(docsDir)`, which has no path-separator boundary. A sibling directory whose name starts with `docs` would pass. Use `path.relative` or append `path.sep` when you fix this.

## HTTP hardening

- `express.json()` has no explicit size limit, so Express's default applies (`server/index.ts:44`).
- No `helmet` or global `cors()` middleware is configured. Extension routes set their own CORS headers.
- CSRF protection (`csurf`) is applied only to the personality-pack routes (`server/routes/personality-packs.ts:12`). Other mutating routes have no CSRF check.

## Secret hygiene

- `.gitignore` excludes `.env`, `env`, `google-credentials.json`, `meowstik-key.json`,
  `google_cloud_key.json`, `sessions/`, `data/`, and `logs/`.
- Keep API keys and OAuth secrets in `.env` or a secrets store outside the repository. Never paste them into the docs or into commits.
- `meow.sh` loads env files from `$HOME/.secrets/.env`, `./.env`, and `/mnt/MyDrive/.secrets/.env`. It also copies a service-account key from a Drive mount into the repository when the file is missing (see [04-SETUP-AND-OPERATIONS.md](./04-SETUP-AND-OPERATIONS.md#meowsh-linux)). Review that behaviour before you reuse the script.
- `meow.sh` starts Chrome with `--no-sandbox` for the debug profile. Do not use that profile for general browsing.
- Run the secret scanner before you commit changes that touch configuration.

## Known gaps

In order of risk:

1. Extension WebSocket has no authentication or origin check (`server/websocket-extension.ts:18-30`).
2. Twilio webhooks do not validate signatures, and the owner check trusts caller ID.
3. Most `/api` routes have no identity check, and the terminal, Python, SSH, and desktop endpoints can run commands.
4. `HOME_DEV_MODE` bypasses sign-in when enabled, and the fallback session secret is in source.
5. The documentation path check is prefix-based (see above).
6. No `helmet`, no explicit body size limit, and no global rate limiting.

Fixing items 1 and 2 first would close the two unauthenticated inbound channels that
accept voice and browser control.
