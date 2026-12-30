# Browser automation

## Native Live Mode

Authenticated `POST /api/live/session` launches an owner-bound headed
Playwright browser in the Node server. The Live WebSocket streams audio, text,
transcripts, function calls, and browser frames. The native session starts in
`user` control mode; the user must explicitly send
`{"type":"control","mode":"ai"}` before Gemini actions can execute.

Implementation:

- `server/services/native-browser-session.ts`
- `server/routes/live.ts`
- `server/routes/computer-use.ts`
- `server/websocket-live.ts`
- `client/src/pages/live.tsx`

Use `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when Chromium is not discoverable.
Ownership checks apply to session creation, frames, actions, and close.

## Browser extension

`browser-extension/` is a Manifest V3 extension. Load it unpacked in Chrome or
Chromium, register through `/api/extension/register`, then connect its
background worker to `/api/extension/connect`. Its HTTP actions use the
short-lived `X-Extension-Token`.

After JavaScript changes:

```bash
pnpm exec tsc -p tsconfig.extension.json --noEmit
```

The extension and Native Live Mode are separate transports. Do not reintroduce
the removed desktop-app, external desktop-agent, relay, or Install/Agents UI
architecture.
