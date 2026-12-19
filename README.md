# Meowstik

Meowstik is a Node/Express and React workspace for a user-controlled Gemini
assistant. The server owns chat, tools, authentication, persistence, browser
automation, integrations, and local project controls; the React client is the
authenticated UI.

## Current architecture

```text
React/Vite client
        │ REST + SSE + WebSocket
        ▼
Express/Node server ── Gemini ── SQLite/Drizzle
        ├── native headed Playwright browser (Live Mode)
        ├── browser extension WebSocket
        ├── Google Workspace, GitHub, Twilio, TTS, search, MCP
        └── local runtime, environment, logs, Git, publishing, deployments
```

Live Mode launches an owner-bound headed Playwright browser in the server
process. The browser starts in `user` control mode; the user must explicitly
hand control to Gemini. There is no external desktop agent, relay service,
desktop app, or `npx meowstik-agent` setup in the current implementation.

## Quick start

Requirements: Node.js 20+, pnpm, a Chromium executable or Playwright-managed
Chromium, and credentials for the integrations you plan to use.

```bash
pnpm install
pnpm run dev
```

The server defaults to `http://localhost:5000`. Configure secrets in `.env`
or through the managed environment UI; never commit credentials. Google OAuth
uses `/api/auth/google` and the callback configured by `GOOGLE_REDIRECT_URI`.
`HOME_DEV_MODE=true` is available for local owner development.

Focused validation:

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
git diff --check
```

## Main capabilities

- Streaming Gemini chat over SSE with multimodal attachments and tool calls.
- Prompt Composer: modular directives, personality, tool guidance, current
  time, attachments, and bounded relevant recall.
- Just-in-time tool declarations: stable core tools are always available;
  domain declarations are selected from the request category.
- Native Playwright Live Mode with streamed browser frames and explicit
  user/AI handoff.
- Chrome/Chromium extension for active-tab DOM actions, capture, analysis,
  side-panel chat, and voice control.
- Google OAuth and Google Workspace operations (Gmail, Drive, Calendar, Docs,
  Sheets, Tasks, Contacts, and Workspace Universal Search where authorized).
- GitHub, Twilio SMS/voice, TTS, image/music generation, search, SSH, hardware,
  and NotebookLM/MCP adapters.
- Local project control pages for runtime, environment, logs, Git, publishing,
  deployments, networking, snapshots, read-to-me, and prompt inspection.

## Documentation

Start at [docs/README.md](docs/README.md). The documentation map and
contributor workflow are in [docs/local-development.md](docs/local-development.md).

| Topic | Document |
|---|---|
| System design and request flow | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Current feature inventory | [docs/FEATURES.md](docs/FEATURES.md) |
| Credentials and external services | [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) |
| Local development and validation | [docs/local-development.md](docs/local-development.md) |
| Verified migration history | [docs/CHANGELOG.md](docs/CHANGELOG.md) |
| Gemini tools | [docs/TOOLS.md](docs/TOOLS.md) |
| Browser automation setup | [docs/AGENTS.md](docs/AGENTS.md) |
| AI contribution rules | [AGENTS.md](AGENTS.md) |

Historical and exploratory material remains under `docs/historical/`,
`docs/archive/`, `docs/core/`, and `docs/galatea/`; it is not an instruction to
use deleted runtime paths.
