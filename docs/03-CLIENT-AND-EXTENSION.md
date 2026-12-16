# Client and Browser Extension

This page covers the React client (`client/`) and the Chrome extension
(`browser-extension/`). The client is a Vite-built single-page app that Express
serves. It uses Wouter for routing, React 19, and Tailwind CSS.

## Routing

`client/src/App.tsx` is the route table. It uses Wouter's `Switch` and `Route`
(`client/src/App.tsx:38`). The table below lists the paths that matter most. Public
pages render without the signed-in layout.

### Public pages

These paths are listed first in `App.tsx`.

| Path | Page |
|------|------|
| `/login` | `LoginPage` |
| `/landing` | `LandingPage` |
| `/install` | `InstallPage` |
| `/website`, `/wiki`, `/projects` | `PublicLandingPage` (`client/src/pages/public-pages.tsx`) |

### Application pages

| Path | Page | Notes |
|------|------|-------|
| `/` | `Home` | Chat home |
| `/live` | `LivePage` | Live voice conversation |
| `/todos` | `TodosPage` | To-do list |
| `/worker-dashboard` | `WorkerDashboardPage` | Worker activity terminal |
| `/voice-lab` | `VoiceLabPage` | TTS and voice experiments. `/speech` redirects here |
| `/workspace` | `WorkspacePage` | Workspace view |
| `/editor`, `/preview`, `/markdown` | Editor, preview, Markdown playground | |
| `/google` | `GoogleServicesPage` | Google Workspace views |
| `/settings`, `/sound-settings`, `/audio`, `/agent-settings` | Settings pages | |
| `/terminal`, `/python`, `/browser` | Terminal, Python sandbox, browser testing |
| `/communications`, `/schedules`, `/queue` | Communications, schedules, task queue | |
| `/database`, `/debug`, `/evolution` | Database explorer, debug, evolution | |
| `/docs/:slug?` | `DocsPage` | Reads Markdown through `GET /api/documentation/*` |
| `/help`, `/vision`, `/marketplace`, `/prompt-composer` | Help, vision, personality packs, prompt composer | |

Unknown paths render `NotFound`.

`client/src/pages/MainLayout.tsx` contains a second, older route table with `/chat`.
No other file imports it, so it does not affect routing.

`/docs/:slug?` links such as `/docs/ragent-index`, `/docs/SYSTEM_OVERVIEW`, and
`/docs/MASTER-ROADMAP` (`client/src/pages/docs.tsx`, `client/src/pages/landing.tsx`) point
at Markdown paths that are no longer in `docs/`. Those pages will show "not found" until
the slugs are updated.

## Voice and barge-in

- **Live conversation** (`client/src/pages/live.tsx`): The page captures the microphone with
  `getUserMedia` and `AudioContext`, and uses speech recognition and voice activity
  detection to find utterances. Final transcripts go over the live socket as
  `{ "type": "text", "text": … }`.
- **Barge-in:** While assistant audio plays, if voice activity is detected, the page stops
  queued audio sources, clears the speaking timeout, and sends `{ "type": "interrupt" }` over
  the socket (`client/src/pages/live.tsx:105-180`, `336-348`).
- **Playback:** `client/src/contexts/tts-context.tsx` decodes base64 audio and plays it with
  `AudioContext`. It tracks the active source and stops the previous one before starting a
  new one.
- **Supporting hooks:** `client/src/hooks/use-voice-recording.ts`,
  `use-voice-activity-detection.ts`, and `use-silence-detection.ts` hold the recording and
  silence-detection logic.

## Worker dashboard

`client/src/pages/worker-dashboard.tsx` renders worker activity in an xterm.js terminal
(`@xterm/xterm` with `@xterm/addon-fit`). Every 2.5 seconds it requests:

- `GET /api/jobs/workers/list` for worker records (`server/routes/jobs.ts:192`).
- `GET /api/orchestrator/logs?limit=100` for recent agent log entries
  (`server/routes/orchestrator.ts:145`). The route requires authentication
  (`isAuthenticated`) and rate limiting.

The server returns only selected fields for each log entry: `id`, `timestamp`, `level`,
`agentId`, `taskId`, and `message` (`server/routes/orchestrator.ts:150-152`). The
client writes each new entry once, tracking seen IDs. The worker lifecycle events come
from `server/services/agent-worker.ts`, which logs messages such as "Worker started job"
and "Worker completed job" (`server/services/agent-worker.ts:136-179`).

If either request fails, the dashboard shows a disconnected state and retries on the next tick.

## Browser extension

The extension is a Chrome Manifest V3 extension in `browser-extension/`. Load it unpacked
from that directory.

| Item | Value (`browser-extension/manifest.json`) |
|------|-------------------------------------------|
| Name and version | "Meowstik AI Assistant", `1.1.0` |
| Background | `background/service-worker.js` (ES module) |
| Content script | `content/content-script.js` with `content/content-style.css`, on `<all_urls>` at `document_idle` |
| Side panel | `side_panel/index.html` (with `popup.js`, `popup.css`, `audio-processor.js`) |
| Permissions | `tabs`, `activeTab`, `storage`, `scripting`, `webNavigation`, `contextMenus`, `notifications`, `clipboardRead`, `clipboardWrite`, `sidePanel`, `downloads` |
| Host permissions | `<all_urls>` |

There is no options page.

### Connection

The service worker opens `ws://localhost:5000/api/extension/connect` by default
(`browser-extension/background/service-worker.js:7`). The URL can be changed with the
`set_server_url` message, which is saved in `chrome.storage.local`. HTTP and HTTPS
addresses are converted to WS and WSS. After connecting, the extension sends
`extension_connected` and a `heartbeat` every 25 seconds.

The full message list, including what the extension does not implement, is in
[02-MCP-AND-TOOL-PROTOCOL.md](./02-MCP-AND-TOOL-PROTOCOL.md#extension-message-protocol).

### Current limits

- Server requests with an `id` receive `Request not supported by this extension.`.
- The side panel sends `process_chat`, but the service worker does not handle it.
- The socket has no authentication. See
  [05-SECURITY-AND-AUTH.md](./05-SECURITY-AND-AUTH.md#chrome-extension).

## Related projects

- `desktop-app/`: an Electron project (`npm start` runs `electron .`, `npm run build` runs `tsc`).
- `vscode-extension/`: a VS Code extension with its own `package.json`. Its `/api/vscode/connect`
  socket is served by the main server.

Neither project is built by the root `npm run build`.
