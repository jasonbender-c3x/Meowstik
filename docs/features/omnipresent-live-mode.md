# Omnipresent Live Mode: Feasibility and Architecture

**Status: Proposal.** The current `/live` page provides the voice-streaming
foundation, but browser-context Live Mode and a UI-free Linux desktop agent are
not implemented.

## Feasibility

| Target | Feasibility | Main constraint |
|---|---|---|
| Browser extension | Feasible as an explicitly started side-panel session | A Manifest V3 service worker is event-driven and can be suspended; it should not own continuous microphone capture or the live audio socket. |
| Linux desktop agent | Feasible by extending the Electron launcher and desktop-agent protocol | The current Electron app always opens a visible window, starts the server from the source checkout, and does not include a local desktop-agent runtime. |

The web Live Mode client in [`client/src/pages/live.tsx`](../../client/src/pages/live.tsx)
creates a session through `/api/live/session`, captures audio with an
`AudioWorklet`, and streams audio/text over `/api/live/stream/:sessionId`.
`server/websocket-live.ts` handles those messages and already supports linking
a live session to a desktop session for `computer_*` calls.

The extension in [`browser-extension/`](../../browser-extension/) already has
an MV3 manifest, side panel, service worker, and page content script. However,
its service worker currently sends an empty capability list and rejects
unsupported requests; the side-panel audio initializer is only a placeholder.
The extension does not yet connect its voice UI to the Live Mode session
protocol or supply active-page context to that session.

The current [`desktop-app/src/main.ts`](../../desktop-app/src/main.ts) starts
the server and opens a 1200×800 window. The desktop WebSocket relay and
`computer_*` tools exist, but the repository does not include a Linux local
agent that captures the screen and executes input events. The relay therefore
does not, by itself, provide desktop control.

## Browser extension architecture

Keep the extension as an optional, user-visible browser companion rather than
an always-on listener:

1. The user opens the side panel and explicitly starts or stops Live Mode.
2. The side panel requests microphone access from that user gesture, creates a
   Live session through the existing session endpoint, and owns the audio
   worklet and live WebSocket for the duration of the panel session. Keeping
   these long-lived resources out of the service worker avoids MV3 worker
   suspension interrupting the conversation.
3. The service worker coordinates tab operations and forwards messages; the
   content script reads the active tab's title, URL, and bounded, user-requested
   page text/interactive-element summary. Send page context through a distinct,
   typed server message rather than treating scraped page text as a user utterance.
4. The server associates that context with the Live session and provides it to
   the model as untrusted page data. Existing `audio`, `text`, `interrupt`,
   `persona`, and `linkDesktop` messages can remain unchanged.

Manifest V3 already provides the necessary extension shape and side-panel
permission. The broad `<all_urls>` host permission should be reduced or made
optional where practical; otherwise, document why it is necessary and let the
browser's site-access controls govern use. Do not collect page content or
microphone audio until the user starts a session. Browser-internal pages and
some cross-origin frames cannot be inspected by content scripts and must be
reported as unavailable, not worked around.

## UI-free Linux desktop-agent architecture

“Invisible” should mean no chat window covering the user's work, not silent
or undisclosed monitoring. Use an opt-in background/tray application with an
obvious active-microphone/screen-sharing indicator, a global pause/stop
shortcut, and microphone and screen capture off by default.

```text
Linux tray / hotkey / consent controls
                 │ start, stop, status
                 ▼
Electron main process ── starts packaged Meowstik server
        │
        ├── Live audio client ── /api/live/session + /api/live/stream/:id
        │
        └── Local desktop agent ── /ws/desktop/agent/:sessionId
                 │
                 ├── Screen frames and input execution (existing relay protocol)
                 ├── Linux accessibility tree (AT-SPI, when supported)
                 └── Browser DOM context (extension or explicitly connected browser)
```

The main process should coordinate lifecycle, tray state, and shutdown; keep
audio capture and screen/input handling in isolated components rather than
enabling Node integration in a page renderer. Reuse the Live session/WebSocket
protocol and the desktop relay where possible. Add a packaged local agent that
authenticates to a desktop session, captures frames, and executes only
validated input events. AOM/DOM should provide semantic targets when available;
computer-vision screenshots and coordinates are a fallback, not an assumed
replacement for browser DOM access.

The Electron launcher and local runtime are separate concerns from the
Meowstik server. A Linux package must bundle a production server entry point and
runtime assets; the existing launcher forks `server/index.ts` through `tsx`
from a monorepo checkout and is not yet a distributable headless package.
Validate audio capture and accessibility support on the targeted Linux desktop
environments before choosing a native audio or AT-SPI binding.

## Security boundaries and rollout

- Require explicit, revocable consent before opening the microphone, capturing
  the screen, or enabling computer control. Show status and provide a reliable
  stop action even when the browser is full-screen.
- Authenticate the desktop agent and bind it to the user's authorized session;
  do not rely on tokenless development connections for packaged use.
- Treat page text, accessibility output, and screen contents as untrusted
  input. Keep them separate from system instructions, bound their size, and
  avoid collecting passwords or other sensitive form values by default.
- Start with read-only context and user-confirmed actions. Require confirmation
  for destructive, external, or credential-bearing actions, and keep an
  auditable record of tool actions without storing raw audio or screen contents
  by default.
- Test browser permission revocation, extension/service-worker restart, socket
  loss, app shutdown, and Linux audio-device loss before describing either path
  as production-ready.

Recommended delivery order: (1) wire Live Mode to the side panel and add
session-scoped page context; (2) implement an authenticated local Linux agent
and visible tray lifecycle; (3) package and test the Linux app on supported
desktop environments. The existing code makes both directions technically
plausible, but neither a manifest edit alone nor hiding the current Electron
window delivers the requested feature.
