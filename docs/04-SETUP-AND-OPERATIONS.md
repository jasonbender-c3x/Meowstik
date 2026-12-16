# Setup and Operations

This page covers local setup on Linux (Debian and Ubuntu family) and macOS, the
launch scripts, environment variables, npm scripts, testing, and deployment status.
For a shorter path, read [00-QUICK-START.md](./00-QUICK-START.md).

## Platform support

| Platform | Status |
|----------|--------|
| Linux (Debian/Ubuntu) | Supported. `meow.sh` and `start.sh` are written for it. |
| macOS | Not tested by these docs. The Node server and client are not platform-specific, but the launch scripts are Linux-only: they call `google-chrome`, `fuser`, `pgrep`, `rclone`, and `sudo`. On macOS, start Chrome manually with the debug flag (see [Chrome remote debugging](#chrome-remote-debugging)). |
| Windows | Not covered by the scripts. Use WSL2 with the Linux instructions. |

## Prerequisites

- Node.js 20 or newer (`package.json` `engines.node`).
- npm. The README installs with `npm install`. The repository also includes
  `pnpm-lock.yaml` and `pnpm-workspace.yaml`, and `meow.sh` and `meow-test.sh` run
  `pnpm run dev`. Install pnpm if you use those scripts.
- Git.
- A Gemini API key for chat and voice.
- Google Chrome, for browser tools and the extension.
- Optional: `rclone` and a Google Drive remote if you use the Drive mount in `meow.sh`.

## Install and configure

```bash
npm install
mkdir -p data
```

Create `.env` in the repository root. `.env` is git-ignored. Do not commit it.
`start.sh` tells you to copy `.env.example`, but that file is not in the repository.
Create `.env` by hand.

## Environment variables

Only the names are listed here. Values belong in `.env` or a secrets store. Names are
taken from the code; see the file reference for each one.

| Group | Variables | Used by |
|-------|-----------|---------|
| Gemini | `GEMINI_API_KEY` (required for chat), `COMPUTER_USE_MODEL`, `GEMINI_SMS_MODEL` | `server/routes.ts`, `server/routes/*.ts` |
| Google OAuth and APIs | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT` | `server/googleAuth.ts`, `server/integrations/google-auth.ts`, `server/integrations/expressive-tts.ts` |
| Google search | `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID`, `EXA_API_KEY` | `server/integrations/web-search.ts` |
| Server and session | `PORT` (default `5000`), `HOST` (default `localhost:5000`, used to build the OAuth callback), `NODE_ENV`, `SESSION_SECRET`, `FRONTEND_URL`, `ENABLE_DESKTOP_AGENT` | `server/index.ts`, `server/googleAuth.ts`, `server/routes/status.ts` |
| Development auth | `HOME_DEV_MODE`, `HOME_DEV_EMAIL` | `server/homeDevAuth.ts`, `server/routes/middleware.ts` |
| Database | `DATABASE_URL` | `server/routes/database-admin.ts`. The runtime database is always `data/meowstik.db` (`server/db.ts`). |
| Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `OWNER_PHONE_NUMBER`, `BASE_URL` | `server/integrations/twilio.ts`, `server/routes/twilio.ts`, `server/routes/communications.ts` |
| GitHub Copilot | `COPILOT_MODEL`, `COPILOT_CLI_PATH`, `COPILOT_CLI_URL`, `COPILOT_GITHUB_TOKEN`, `COPILOT_USE_LOGGED_IN_USER`, `COPILOT_LOG_LEVEL` | `server/services/copilot-service.ts` |
| Browser and proxy | `CUSTOM_BROWSER_WS_ENDPOINT`, `CUSTOM_BROWSER_AUTH_TOKEN`, `BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID`, `RESIDENTIAL_PROXY_URL`, `RESIDENTIAL_PROXY_USER`, `RESIDENTIAL_PROXY_PASSWORD`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | `server/integrations/custom-browser.ts`, `server/routes/playwright.ts` |
| Launch script | `GITHUB_TOKEN` (filled from `gh auth token` when unset) | `meow.sh` |
| Legacy hosting | `REPL_SLUG`, `REPL_OWNER`, `REPLIT_DEV_DOMAIN`, `REPLIT_DOMAINS`, `REPLIT_CONNECTORS_HOSTNAME`, `REPL_IDENTITY`, `WEB_REPL_RENEWAL` | `server/routes/status.ts`, `server/integrations/google-auth.ts`. These are Replit-era hooks. Setting them is not needed for local use. |

`server/load-env.ts` loads `.env` at startup. `meow.sh` loads three files in order, and
later files override earlier ones: `$HOME/.secrets/.env`, `./.env`, and
`/mnt/MyDrive/.secrets/.env`.

## npm scripts

From `package.json`:

| Command | Runs | Notes |
|---------|------|-------|
| `npm run dev` | `tsx server/index.ts` | Development server with Vite middleware on `PORT` (default 5000). |
| `npm run build` | `vite build` | Writes the client to `dist/public`. |
| `npm run lint` | `eslint "client/src/**/*.{ts,tsx}" --max-warnings=0` | Lints the client only. |
| `npm test` | `vitest run` | Runs `tests/**/*.test.{ts,tsx}` (see [Testing](#testing)). |
| `npm run db:push` | `drizzle-kit push` | Applies `shared/schema.ts` to `data/meowstik.db`. |
| `npm run db:studio` | `drizzle-kit studio` | Opens the Drizzle browser UI. |

There is no `start` script. Production therefore has no `npm start` command; see
[Deployment](#deployment).

## Launch scripts

### `meow.sh` (Linux)

`meow.sh` is the full local launcher. It takes no command-line flags. In order, it:

1. Loads the three env files listed above and sets `GITHUB_TOKEN` from `gh` if needed.
2. Sets `PORT=5000` and `FRONTEND_PORT=5173`, then kills whatever is listening on those
   ports with `fuser -k` and stops stray `tsx server/index.ts` processes.
3. Starts screen recording through `scripts/screen-record.sh` if that helper exists.
4. Starts Chrome with `--remote-debugging-port=9222`, `--user-data-dir=/tmp/chrome-debug`,
   and `--no-sandbox`, and opens `http://localhost:5000`. It skips this step if debug Chrome
   is already running.
5. Opens a log window (`qterminal` or `xterm`) that tails `$LOG_DIR/server.log`.
6. Starts the server with `NODE_OPTIONS="--max-old-space-size=2048" PORT=$PORT pnpm run dev`,
   piped to `tee` so output is also written to the log.
7. After the server process exits, it mounts `gdrive:` with `rclone` at `/mnt/MyDrive`. It also copies a service-account
   key from that mount into `/home/runner/workspace/Meowstik/meowstik-key.json` if the file is missing.

Things to know before you run it:

- `LOG_DIR` is hardcoded to `/home/runner/logs` (`meow.sh`, top of file).
- Steps 6 and 7 are in the wrong order for a local machine. The server runs in the
  foreground, so the Drive mount and key copy happen only after it stops.
- The Drive key copy is specific to one workstation. Skip it elsewhere.
- `--no-sandbox` disables Chrome's sandbox. Use this flag only for the local debug profile.

### `start.sh`

`start.sh` checks for `.env`, runs `npm install` when `node_modules` is missing, and asks
whether to run development or production. Choice 1 runs `npm run dev`. Choice 2 runs
`npm run build` and then `npm start`. **`npm start` is not defined in `package.json`, so
choice 2 fails.** Use the production steps in [Deployment](#deployment) instead.

### `meow-test.sh`

`meow-test.sh` clears ports, optionally starts screen recording and debug Chrome on 9222,
optionally tails logs in `xterm`, and then runs `pnpm run dev`.

### Chrome remote debugging

Debug Chrome listens on port `9222` for Chrome DevTools Protocol clients. To start it by hand:

```bash
# Linux
google-chrome --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-debug http://localhost:5000

# macOS
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-debug http://localhost:5000
```

Check that the endpoint responds with `curl http://localhost:9222/json/version`.

## Database

- File: `data/meowstik.db` (SQLite, WAL mode). `data/` is git-ignored. Create it before the first run.
- Schema: `shared/schema.ts`. Generated SQL is in `migrations/`.
- Apply the schema with `npm run db:push`. Server startup does not run the migrations.
- `npm run db:studio` opens a browser UI over the same file.
- `scripts/db-export.ts` and `scripts/db-import.ts` are maintenance utilities.

## Testing

- `npm test` runs `vitest run`. The Vitest config (`vitest.config.ts`) includes only
  `tests/**/*.test.{ts,tsx}`. Test files under `src/` and `server/` are not picked up.
- The `tests/` directory includes `tests/repository-index.test.ts`, which fails if any
  local link in `README.md` or `docs/README.md` points at a missing file.
- `npm run lint` runs ESLint on the client sources.
- No CI workflow is present (there is no `.github/` directory), so these commands run only when you run them.

## Deployment

What exists today:

- No Dockerfile, no `.github/workflows`, and no `Procfile`.
- `.devcontainer/devcontainer.json` uses the `mcr.microsoft.com/devcontainers/universal:2` image and adds the Gemini CLI feature.
- `npm run build` runs `vite build`. Its output directory is `path.resolve(__dirname, "..", "dist", "public")` (`vite.config.ts:32`), which is **one level above the repository**. The server reads `<repo>/dist/public` (`server/vite.ts:66-67`) and throws at startup if it is missing. As configured, a production build is not picked up by the server.

Verified behaviour: `npm run build` succeeds, `npm run dev` serves `/api/health` and the client, and
`NODE_ENV=production npx tsx server/index.ts` exits with `Could not find build directory`.
Until the output path is corrected, the server cannot serve a production build from this
checkout. The intended steps, once the path is fixed, are:

```bash
npm run build
NODE_ENV=production PORT=5000 npx tsx server/index.ts
```

Set `SESSION_SECRET`, `GOOGLE_REDIRECT_URI` (or `HOST`), and `NODE_ENV=production` before you
expose the server. `NODE_ENV=production` also makes session cookies `secure` (see
[05-SECURITY-AND-AUTH.md](./05-SECURITY-AND-AUTH.md)).


## Troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| `Could not find build directory … Run 'npm run build' first.` | Build output is written outside the repo (`vite.config.ts:32`). Use development mode (`npm run dev`) until the path is fixed. See [Deployment](#deployment). |
| `start.sh` option 2 fails at `npm start` | No such script. Run `npm run build` and the production command above. |
| `start.sh` reports `.env file not found` and suggests `.env.example` | The example file is not in the repo. Create `.env` manually. |
| SQLite fails to open `data/meowstik.db` | The `data/` directory is missing. Run `mkdir -p data`. |
| `GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set` | Google sign-in is disabled. Set both variables to enable OAuth. |
| Port 5000 is busy | `meow.sh` clears it. Otherwise stop the process listening on the port, or set `PORT`. |
| Vite does not start in development | The server logs `VITE FAILED TO START` and continues without the frontend. Check the console output. |
