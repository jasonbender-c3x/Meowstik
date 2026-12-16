# Architecture

Meowstik is a single Node.js process that serves a React client, exposes REST and
Server-Sent Events (SSE) APIs, hosts several WebSocket bridges, and stores state in
SQLite. Google Gemini provides chat, function calling, live voice, and tool
prediction. Google Cloud Text-to-Speech provides speech output.

```text
Browser (React client)  ──REST / SSE──────────┐
Browser (live voice)    ──WS /api/live/…──────┤
Chrome extension        ──WS /api/extension/──┤
Twilio Media Streams    ──WS /streams/twilio──┤
Terminal / desktop / collab / VS Code ─ WS ───┤
                                              ▼
                        Express server (server/index.ts)
                          ├─ auth: express-session + Passport
                          ├─ /api/* routers (server/routes.ts, server/routes/)
                          ├─ tool dispatcher (server/services/tool-dispatcher.ts)
                          ├─ Gemini clients (@google/genai)
                          ├─ Google TTS (server/integrations/expressive-tts.ts)
                          └─ SQLite via better-sqlite3 + Drizzle (data/meowstik.db)
```

## Process startup

`server/index.ts` performs these steps in order:

1. Loads environment variables through `./load-env.js`.
2. Creates the Express app and an HTTP server, and configures session and Passport
   authentication (`server/googleAuth.ts`).
3. Registers `GET /api/health`, which returns `{"status":"alive"}` (`server/index.ts:56`).
4. Attaches the WebSocket servers for live voice, terminal, Twilio, extension, and
   VS Code (`server/index.ts:65-70`).
5. Calls `registerRoutes`, which mounts the `/api` router (`server/routes.ts:2257`).
6. Mounts static or Vite middleware last, because its catch-all route must follow the
   API routes (`server/index.ts:82-94`):
   - In development (`app.get("env") === "development"`), `setupVite` runs
     (`server/vite.ts`).
   - Otherwise `serveStatic` serves `dist/public`. It throws if the client has not
     been built (`server/vite.ts:66-70`).
7. Listens on `PORT` (default `5000`) (`server/index.ts:96`).

## HTTP route groups

All groups are mounted under `/api` (`server/routes/index.ts`). The table lists the
base path and the implementation file.

| Base path | File |
|-----------|------|
| `/auth` | `server/routes/auth.ts` |
| `/drive`, `/gmail`, `/calendar`, `/docs`, `/sheets`, `/tasks` | `server/routes/drive.ts`, `gmail.ts`, `calendar.ts`, `docs.ts`, `sheets.ts`, `tasks.ts` |
| `/speech` and `/tts` (alias) | `server/routes/speech.ts` |
| `/terminal`, `/music`, `/image`, `/python`, `/playwright` | `server/routes/terminal.ts`, `music.ts`, `image.ts`, `python.ts`, `playwright.ts` |
| `/status`, `/feedback`, `/queue`, `/orchestration` | `server/routes/status.ts`, `feedback.ts`, `queue.ts`, `orchestration.ts` |
| `/extension`, `/agent`, `/agents` | `server/routes/extension.ts`, `agent.ts`, `agents.ts` |
| `/live`, `/desktop`, `/computer-use`, `/collab` | `server/routes/live.ts`, `desktop.ts`, `computer-use.ts`, `collab.ts` |
| `/jobs`, `/twilio`, `/communications` | `server/routes/jobs.ts`, `twilio.ts`, `communications.ts` |
| `/orchestrator`, `/database`, `/branding`, `/user-agents` | `server/routes/orchestrator.ts`, `database-admin.ts`, `branding.ts`, `user-agents.ts` |
| `/personality-packs`, `/hardware`, `/todos`, `/prompt-composer` | `server/routes/personality-packs.ts`, `hardware.ts`, `todo.ts`, `prompt-composer.ts` |

Routes defined directly in `server/routes.ts` include chat (`/api/chats`), the JIT
tool endpoints (`/api/jit/*`), the documentation reader (`/api/documentation/*`),
and debug and codebase endpoints. `/api/playbooks` and `/api/diag` are also mounted
there. The `/web` router is commented out and not mounted (`server/routes/index.ts`).

## Data layer

- **Database:** `server/db.ts` opens `data/meowstik.db` with `better-sqlite3` and sets
  `journal_mode = WAL` (`server/db.ts:6-17`). The `data/` directory must already exist;
  the module does not create it, despite its comment.
- **Schema:** Drizzle tables are defined in `shared/schema.ts`. `drizzle.config.ts`
  points at that file, uses the SQLite dialect, and writes to `./migrations`.
- **Migrations:** `migrations/` holds generated SQL such as `0000_daily_surge.sql`.
  Server startup does not call a migrator. Apply the schema with `npm run db:push`
  (`drizzle-kit push`). Use `npm run db:studio` to browse it.
- **Google tokens:** OAuth tokens are stored in the application database under a
  single default record (`server/integrations/google-auth.ts:163-175`).
- **Sessions:** express-session uses a file store in `./sessions`
  (`server/googleAuth.ts:28-49`).

## WebSocket channels

The HTTP server's `upgrade` event dispatches to these handlers by path.

| Path | Module | Purpose |
|------|--------|---------|
| `/api/live/stream/:sessionId` | `server/websocket-live.ts:31-41` | **Live** voice session bridge to Gemini Live |
| `/api/extension/connect` | `server/websocket-extension.ts:21-27` | **Extension** control channel for the Chrome extension |
| `/streams/twilio` | `server/websocket-twilio.ts:250-262` | **Twilio** Media Streams audio |
| `/ws/terminal`, `/ws/terminal-traffic` | `server/websocket-terminal.ts:74-84` | Terminal PTY sessions |
| `/ws/desktop/agent/…`, `/ws/desktop/browser/…` | `server/websocket-desktop.ts:34-41` | Desktop agent and browser bridges |
| `/ws/collab/…` | `server/websocket-collab.ts:92-97` | Collaborative editing |
| `/api/vscode/connect` | `server/websocket-vscode.ts:19-24` | VS Code extension |
| `/api/agent/connect` | `server/routes/agent.ts:223-231` | Local agent connection |

Authentication for these channels is covered in
[05-SECURITY-AND-AUTH.md](./05-SECURITY-AND-AUTH.md). The extension and Twilio
channels currently have no authentication at the socket layer.

## Chat request path

1. The client sends a message to `POST /api/chats/:id/messages` (`server/routes.ts:506`).
2. The handler selects function declarations with `getToolDeclarations(authStatus.isAuthenticated)`
   (`server/routes.ts:766`, from `server/gemini-tools-guest.ts:144`). The full set is sent to
   signed-in users. Guests receive a smaller set (`guestToolDeclarations`). The model is then called
   (`server/routes.ts:748-751`): a request body `model` of `flash` selects `gemini-3-flash-preview`,
   and any other value selects `gemini-2.5-pro`.
3. Model output streams to the client as SSE (`text/event-stream` in `server/routes.ts`).
4. Function calls are passed to `toolDispatcher.executeToolCall` (`server/routes.ts:973`),
   which switches on the tool type and records status (`server/services/tool-dispatcher.ts:85-156`).
   Some results trigger follow-up handling. For example, a successful `say` call generates
   speech audio (`server/routes.ts:1022-1039`).

The tool surface is described in [02-MCP-AND-TOOL-PROTOCOL.md](./02-MCP-AND-TOOL-PROTOCOL.md).

## Voice pipelines

### Gemini Live

1. The client captures microphone audio with `getUserMedia` and `AudioContext`
   (`client/src/pages/live.tsx`).
2. The browser opens `WS /api/live/stream/:sessionId`.
3. `server/websocket-live.ts` forwards the session to a Gemini Live session created in
   `server/integrations/gemini-live.ts`.
4. Audio and text responses return over the same socket. The HTTP routes under
   `/api/live` (for example `GET /api/live/voices`) support session setup.

Barge-in, where the user interrupts the assistant, is handled on the client. See
[03-CLIENT-AND-EXTENSION.md](./03-CLIENT-AND-EXTENSION.md#voice-and-barge-in).

### Text-to-speech

1. The client calls `POST /api/speech/tts` or `POST /api/tts`, the compatibility
   alias. `POST /api/speech/generate` is also available (`server/routes/speech.ts:68-69`).
2. `server/integrations/expressive-tts.ts` calls Google Cloud Text-to-Speech with
   Chirp 3 HD voices.
3. The chat `say` tool uses the same integration (`server/routes.ts:1022-1039`).
4. The client decodes the returned audio and plays it. Playback is managed by
   `client/src/contexts/tts-context.tsx`.

## Client delivery

- Development: `npm run dev` serves the client through Vite middleware on the same port.
- Production: `npm run build` runs `vite build`. Its output goes to `../dist/public` relative to
  the repository (`vite.config.ts:32`), but the server serves `<repo>/dist/public`
  (`server/vite.ts:67`). The two paths do not match, so a production build is not served
  from this checkout. See [04-SETUP-AND-OPERATIONS.md](./04-SETUP-AND-OPERATIONS.md#deployment).

## Known gaps

- `GET /api/documentation/*` reads Markdown from `docs/` (`server/routes.ts:2215-2239`).
  Some client `/docs/*` links point at `ragent/` and `v2-roadmap/` paths that are not in the
  current `docs/` tree, so those links will not render.
- `server/routes/index.ts` has `/web` commented out.
- `desktop-app/` and `vscode-extension/` are separate projects. The server
  references their channels, but these pages do not verify that they are built or released.
