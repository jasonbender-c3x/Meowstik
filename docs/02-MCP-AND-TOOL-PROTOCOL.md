# MCP and Tool Protocol

This page describes how Meowstik exposes tools to the model, how tool calls are
executed, and what the MCP and JIT pieces currently do. Status labels are used
throughout: **active** means the code runs in the normal request path, and
**present, not wired** means the code exists but no runtime path calls it.

## Summary

| Piece | Status | Where |
|-------|--------|-------|
| Gemini function declarations for chat | **active** | `server/gemini-tools.ts` (definitions), `server/gemini-tools-guest.ts` (selection for guests and signed-in users) |
| Tool dispatcher for chat tool calls | **active** | `server/services/tool-dispatcher.ts` |
| Tool name reference for the system prompt | **active** (prompt source) | `prompts/tools.md` |
| JIT tool prediction and context endpoints | **active as HTTP endpoints**; not used by chat | `server/services/jit-tool-protocol.ts`, `/api/jit/*` |
| Stdio MCP client to the Puppeteer MCP server | **present, not wired**; no `server/` module imports it | `server/services/mcp-client.ts` |
| Puppeteer MCP server | present; launched only by the client above | `servers/puppeteer-mcp/src/index.ts` |
| Extension request/response channel | **active** for connection and heartbeat; server-initiated requests are not implemented in the extension | `browser-extension/background/service-worker.js` |

No MCP endpoint (HTTP, SSE, or WebSocket) is mounted by the Express server.

## Tool declarations

`server/gemini-tools.ts` defines the Gemini function declarations (`geminiFunctionDeclarations`).
`server/gemini-tools-guest.ts` decides which of them a request receives. Its
`getToolDeclarations(isAuthenticated)` (line 144) returns the full set for signed-in users,
minus removed tools, and a limited `guestToolDeclarations` set otherwise. `POST /api/chats/:id/messages`
(`server/routes.ts:506`) calls it with the request's auth status (`server/routes.ts:766`) and
sends the result to Gemini as `functionDeclarations`.

The same tool names are described for the system prompt in `prompts/tools.md`, which the
prompt composer loads at startup (`server/services/prompt-composer.ts:148-149`). That file
has sections for Gmail, Calendar, Docs, Sheets, Tasks, Contacts, and file operations, with
parameters listed per tool. Keep the tool names in it identical to the names in
`gemini-tools.ts`.

## Dispatch

`toolDispatcher.executeToolCall(toolCall, messageId, chatId?)`
(`server/services/tool-dispatcher.ts:85`) records the call and switches on the tool type.
The switch covers 24 cases, including:

| Group | Tool types |
|-------|------------|
| Search and shell | `web_search`, `terminal` |
| Files | `file_get` (alias `get`), `file_put` (alias `put`) |
| Database | `db_tables`, `db_query`, `db_insert`, `db_delete` |
| Speech and chat | `say`, `end_turn`, `send_chat` |
| Devices | `soundboard`, `cast`, `camera`, `volume`, `ptz`, `scan`, `snapshot`, `pause`, `resume`, `stop`, `status` |

Some results have follow-up behaviour in the chat handler. For example, a successful
`say` call generates speech audio, and `end_turn` with `shouldEndTurn` ends the turn
(`server/routes.ts:1000-1030`).

### Adding a tool

1. Add the function declaration in `server/gemini-tools.ts`. If guest users should have it, add it to `guestToolDeclarations` in `server/gemini-tools-guest.ts`.
2. Add a `case` and an `execute…` method in `server/services/tool-dispatcher.ts`.
3. Add the tool to the table in `prompts/tools.md`, using the same name and parameters.
4. Add or update a test under `tests/`, then run `npm test`.

## JIT tool protocol

`server/services/jit-tool-protocol.ts` implements a just-in-time tool selector. It asks a
small model (`gemini-3-flash-preview-lite`, `server/services/jit-tool-protocol.ts:328`) to
predict which tools a query needs, and it builds a reduced context for them.

Endpoints, registered in `server/routes.ts`:

| Method and path | Line | Purpose |
|-----------------|------|---------|
| `POST /api/jit/predict` | `server/routes.ts:2055` | Predict tools for a `query` |
| `POST /api/jit/context` | `server/routes.ts:2072` | Build tool context for a query |
| `GET /api/jit/examples` | `server/routes.ts:2089` | Returns the full tool list and manifest |

The normal chat path does not call these endpoints. It sends the full set of declarations
from `getToolDeclarations`. Treat JIT as a separate, callable API until the chat handler
uses it.

## MCP

### Client

`server/services/mcp-client.ts` implements an MCP client. It starts the Puppeteer MCP server
as a child process with `npx tsx servers/puppeteer-mcp/src/index.ts` (`mcp-client.ts:31`) and
talks to it over stdio. It exports a singleton, `mcpClient`.

Nothing under `server/` imports `mcpClient` or `mcp-client`. The module is therefore
**present, not wired**. Calling `mcpClient` from new code would start a child process on
first use.

### Server

`servers/puppeteer-mcp/src/index.ts` is an MCP server that uses `StdioServerTransport`. It is
a separate package in the repository. The Express server does not mount it.

## Extension message protocol

The Chrome extension keeps one WebSocket to `/api/extension/connect`
(`browser-extension/background/service-worker.js`, default `ws://localhost:5000/api/extension/connect`).
The connection is not authenticated; see [05-SECURITY-AND-AUTH.md](./05-SECURITY-AND-AUTH.md#chrome-extension).

Messages the extension sends:

| `type` | When |
|--------|------|
| `extension_connected` | After the socket opens, with `capabilities: []` |
| `heartbeat` | Every 25 seconds while the socket is open |

Messages the extension handles from the server:

| `type` | Behaviour |
|--------|-----------|
| `download_file` | Saves the supplied `content` as `filename` through the extension |
| `get_connection_status` | Replies with the current connection state |
| `set_server_url` | Normalises and stores a new WebSocket URL, then reconnects |

Any server message that carries an `id` receives the reply
`{"id": …, "error": "Request not supported by this extension."}`. The extension does not
implement request handling beyond the types above.

The side panel sends `process_chat` (`browser-extension/side_panel/popup.js:100`), but the
service worker has no handler for that type. Chat from the side panel is therefore not
connected to the server path in the current code.

### HTTP endpoints for the extension

| Method and path | Auth | Purpose |
|-----------------|------|---------|
| `POST /api/extension/register` | none | Issues an in-memory extension token (`server/routes/extension.ts:65`) |
| `POST /api/extension/action` | `X-Extension-Token` header or `token` body field | Runs an action on the extension (`server/routes/extension.ts:94`) |
| `POST /api/extension/connect` | none | HTTP route on the same path as the WebSocket (`server/routes/extension.ts:608`) |

Tokens are held in memory and are lost on restart.

## Gemini Live tool calls

The Live session has its own function-response path. `server/integrations/gemini-live.ts`
builds `functionResponse` parts for tool results (around line 733-744). These calls are
separate from the chat tool dispatcher above.
