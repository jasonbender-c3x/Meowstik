# Architecture

## Runtime shape

```mermaid
graph TD
  User --> Client[React/Vite client]
  Client -->|REST + SSE| Server[Express Node server]
  Client -->|WebSocket| Live[Live stream]
  Server --> Gemini[Google Gemini]
  Server --> DB[(SQLite / Drizzle)]
  Server --> Native[Native Playwright browser]
  Server <-->|WebSocket| Extension[Chrome extension]
  Server --> Google[Google Workspace]
  Server --> GitHub[GitHub]
  Server --> Twilio[Twilio]
  Server --> MCP[MCP clients]
```

`server/index.ts` creates the HTTP server, installs Google/Passport session
authentication, registers API routes, attaches WebSocket handlers, and serves
Vite in development or static assets otherwise. `server/routes.ts` owns chat
CRUD and the streaming chat loop; `server/routes/index.ts` mounts domain
routers under `/api`.

## Chat request flow

1. `POST /api/chats/:id/messages` validates ownership and stores the user
   message.
2. `PromptComposer` combines core directives, personality, tool instructions,
   attachments, date/time, and bounded recall context.
3. JIT classification selects request-scoped Gemini declarations.
   `terminal`, `get`, `put`, `append`, and `web_search` are the stable core;
   domain categories add Google, GitHub, browser, codebase, communication, and
   other declarations. Guest requests use the guest allowlist.
4. Gemini streams text and function calls. `ToolDispatcher` executes calls,
   including registered MCP adapters, and feeds results back into the loop.
5. Text, tool events, usage, and completion are streamed to the client as SSE.

JIT declaration selection is not arbitrary MCP schema discovery. MCP schemas
can be listed by `MCPClient`, but the chat path currently uses checked-in
declarations and dispatches selected calls to configured MCP clients.

## Live Mode and browser control

`POST /api/live/session` creates an authenticated live session and an
owner-bound `NativeBrowserSessionService` session. The service launches
headed Chromium through Playwright, captures JPEG frames, and executes
computer actions. Sessions begin in `user` mode. The Live WebSocket at
`/api/live/stream/:sessionId` carries audio, text, transcripts, function calls,
browser frames, and control-mode changes. AI actions are rejected until the
user sends the explicit `ai` handoff.

The browser extension is a separate path. Its WebSocket is
`/api/extension/connect`; its HTTP API is mounted at `/api/extension` and uses
short-lived extension tokens. It controls the user's active browser tabs and
does not share the native Live browser session.

The removed `desktop-app`, external desktop-agent, desktop relay, and
`/install`/Agents collaboration UI are not part of this architecture.
`package.json` still contains some Electron/build dependencies for historical
compatibility, but there is no active Electron application under the current
tree.

## Authentication and data

Google OAuth is implemented in `server/googleAuth.ts` with Passport,
`express-session`, and file-backed sessions under `sessions/`. Google
Workspace reauthorization and scope checks are in
`server/integrations/google-auth.ts`. CSRF protection is available through
`getCsrfProtection()`. The primary application data layer is SQLite-compatible
Drizzle storage (`server/db.ts`, `server/storage.ts`, `shared/schema.ts`);
the environment may also retain legacy PostgreSQL configuration.

## Key directories

```text
client/src/                  React pages, chat UI, and control-plane pages
server/routes.ts             Chat and SSE loop
server/routes/               Domain API routers
server/services/             Prompt, JIT, dispatch, recall, runtime, Git, MCP
server/integrations/         Google, Gemini Live, Twilio, TTS, search, etc.
server/websocket-live.ts     Gemini Live and browser-frame stream
server/websocket-extension.ts Extension transport
shared/                      Schema and shared client/server types
mcp/registry.json            MCP server catalog
prompts/                     Prompt source fragments
tests/                       Vitest tests
```
