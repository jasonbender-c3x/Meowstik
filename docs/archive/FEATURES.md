# Features

This inventory is verified against `client/src`, `server/routes`,
`server/services`, and `server/integrations`.

## Active

### Chat and prompt assembly

- Gemini chat with persisted chats/messages, multimodal attachments, SSE
  streaming, tool-call events, feedback, and usage logging.
- `server/services/prompt-composer.ts` assembles prompt fragments, personality,
  tool guidance, current date/time, attachments, and relevant recall.
- `server/services/jit-tool-protocol.ts` selects a small declaration set per
  request, with stable filesystem/terminal/search tools and category-specific
  additions.

### Native Live Mode

- `/live` provides Gemini Live audio/text conversation and voice selection.
- Each authenticated session launches a headed Playwright browser in process.
- Browser frames stream to the client; actions include click, move, type, key,
  scroll, wait, and screenshot.
- User control is the default. The user explicitly switches the browser to AI
  control; ownership checks prevent cross-user access.

### Browser extension

`browser-extension/` is a Manifest V3 extension with a side panel, content
scripts, background WebSocket, page analysis, capture, DOM actions, Gemini
control, and console/network inspection.

### Workspace and external services

- Google OAuth and Workspace: Gmail, Drive, Calendar, Docs, Sheets, Tasks,
  Contacts, and Workspace Universal Search.
- GitHub repository, issue, branch, commit, and pull-request operations.
- Twilio SMS and voice webhooks/media streams.
- Google/ElevenLabs TTS, expressive speech, image/music generation, web search,
  SSH, hardware adapters, and NotebookLM/MCP integrations.

### Local control plane

Authenticated UI pages and matching API routers cover runtime services,
environment/secrets metadata, logs and LLM captures, Git, publishing,
deployments, networking, snapshots, read-to-me, personality packs, prompt
inspection, jobs, queues, schedules, and diagnostics.

### MCP

The checked-in registry supports local stdio servers and remote streamable HTTP
servers. Current registry entries are in `mcp/registry.json`; the active
client implementations are in `server/services/mcp-client.ts`.

## Removed or replaced

- The Electron `desktop-app`, external desktop-agent package, relay service,
  desktop WebSocket, and `/install`/collaboration/Agents UI were removed from
  the active tree. See [CHANGELOG](./CHANGELOG.md).
- Native Playwright Live Mode replaced the external desktop-agent path for
  browser control. The extension remains a separate active integration.
- The former RAG/knowledge-ingestion/kernel direction was removed in commit
  `161dec5`; current recall and summarization services are the active context
  path.
