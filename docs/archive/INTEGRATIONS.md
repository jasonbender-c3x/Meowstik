# Integrations

Integrations are implemented under `server/integrations/`, exposed through
routers in `server/routes/`, and dispatched from
`server/services/tool-dispatcher.ts`. Configure only the providers you use.
Keep all secrets in `.env` or the Environment/Secrets control plane.

## Google

Google OAuth is the primary identity flow (`server/googleAuth.ts`). Set
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` (or
`HOST`). Google Workspace services use the stored OAuth token; Workspace
Universal Search additionally checks required scopes before calling its remote
MCP endpoint. `GOOGLE_WORKSPACE_REDIRECT_URI` is used by the separate
Workspace authorization flow.

Implemented service adapters include Gmail, Drive, Calendar, Docs, Sheets,
Tasks, and Contacts. Google Cloud/Vertex credentials may be supplied with
`GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_SERVICE_ACCOUNT_JSON`,
`GOOGLE_CLOUD_PROJECT`, and `GOOGLE_CLOUD_LOCATION`.

## Gemini and Live Mode

Gemini clients are created by `server/services/google-genai.ts` and used by
chat, computer-use planning, extension analysis, and Gemini Live. Relevant
configuration includes `GEMINI_API_KEY`, `COMPUTER_USE_MODEL`, and
`GEMINI_SMS_MODEL`.

Live Mode uses Playwright in the server process. Set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` only when default Chromium discovery is
insufficient. No external desktop agent or relay is required.

## Browser extension

Load `browser-extension/` as an unpacked Manifest V3 extension. It obtains a
short-lived token from `/api/extension/register`, uses `/api/extension/action`
and `/api/extension/gemini/control`, and connects to
`/api/extension/connect`. Extension origin handling and token validation are
implemented in `server/routes/extension.ts`.

## MCP

`mcp/registry.json` is the canonical catalog. Local stdio clients spawn the
registered command; remote clients use authenticated streamable HTTP. Active
instances include Puppeteer, NotebookLM, Gemini Notebook, memory,
sequential-thinking, Google Workspace Universal Search, and IONOS. The chat
request path uses declared tools and configured adapters; it does not blindly
expose arbitrary remote schemas.

## GitHub

`server/integrations/github.ts` uses Octokit for repository and GitHub
automation. Depending on the operation, configure `GITHUB_PAT`,
`COPILOT_GITHUB_TOKEN`, or the authenticated CLI environment.

## Twilio

`server/integrations/twilio.ts` and the Twilio WebSocket route support SMS,
voice webhooks, media streams, recording/transcription flows, and owner
communication. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_PHONE_NUMBER`, and, where needed, `OWNER_PHONE_NUMBER`.
The former communications UI was removed; the backend integration remains.

## Voice, search, and media

- Google Cloud TTS and optional ElevenLabs (`TTS_PROVIDER`, `ELEVENLABS_API_KEY`)
- Google Custom Search (`GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID`)
- Browserbase fallback (`BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID`)
- Image/music generation (`IMAGE_MODEL`, Google Cloud credentials)

## Local operations and security

`DATABASE_URL` is retained for environments that provide PostgreSQL-compatible
storage, while local development uses the repository's SQLite-compatible
storage and Drizzle schema. `SESSION_SECRET` must be a strong production
secret. Never place tokens, OAuth client secrets, service-account JSON, or
personal access tokens in tracked files; redact them from logs and test output.
