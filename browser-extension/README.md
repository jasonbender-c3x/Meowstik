# Meowstik Browser Extension

Browser assistant extension with a side-panel UI and an experimental server connection.
The voice-first DOM bridge described below is a proposal, not an available feature.

## Features

- **Side panel**: Configure the server connection and export displayed chat.
- **Content script**: Contains page extraction and interaction handlers, but the
  background WebSocket worker does not route server commands to them.
- **Voice and chat**: The side panel contains UI placeholders; voice initialization
  and background chat handling are not implemented.

## Installation

### From Source (Development)

The extension is plain JavaScript and loads directly from `browser-extension/`;
no build step is required.

1. Clone or download the repository
2. Generate icons (if not already present):
   ```bash
   python3 scripts/generate-icons.py
   ```
3. Open Chrome and go to `chrome://extensions/`
4. Enable "Developer mode" (top right toggle)
5. Click "Load unpacked"
6. Select the `browser-extension` directory

After changing extension files, reload the extension on `chrome://extensions/`.
To check the JavaScript files with TypeScript without emitting build output, run
`npx tsc -p tsconfig.extension.json --noEmit` from the repository root.

### Configuration

1. Click the Meowstik extension icon
2. Go to Settings tab
3. Enter your server URL (default: `wss://your-app-url.com`)
4. Click "Connect"

### Gemini hands-free

Sign in to Gemini and the configured Meowstik server in Chrome. On
`https://gemini.google.com/`, open an idle chat with an empty composer and
select **Start hands-free request**. Allow microphone access if prompted, speak,
and finish dictation using Gemini's microphone control. The extension sends the
dictated request once and reads the completed response using Meowstik's speech
service. Select **@desktop commander** before starting only when the request
needs local computer interaction. Cancel stops the pending automation; it cannot
undo a submission already made or stop Gemini's microphone. Stop the microphone
in Gemini if it is still recording after cancellation or timeout.

The extension does not send extra prompts or bypass Gemini authentication,
provider limits, or safeguards. Gemini Canvas uploads and iterative edits remain
user-controlled in Gemini. The extension relies on Gemini's English-labelled
controls and response markup; if those change, it may time out rather than
submit or speak. If Gemini submits dictation itself, the extension will not
submit it again and cannot add the optional mention after the fact. Speech
requires access to the configured server and its TTS service; responses over
20,000 characters are not sent to speech. See `gemini.md` for the behavior.

## Keyboard Shortcuts

- `Ctrl+Shift+M` (Cmd+Shift+M on Mac): Open popup
- `Ctrl+Shift+V`: Start voice conversation
- `Ctrl+Shift+S`: Quick capture screen

## Architecture

```
browser-extension/
├── manifest.json          # Extension configuration
├── background/
│   └── service-worker.js  # Persistent WebSocket connection
├── content/
│   ├── content-script.js  # Page interaction & DOM access
│   └── content-style.css  # Injected styles
├── side_panel/
│   ├── index.html         # Side panel UI
│   ├── popup.css          # Popup styles
│   ├── popup.js           # Popup logic
│   └── audio-processor.js # Voice audio worklet
└── icons/                 # Extension icons
```

## Proposed voice-first DOM bridge

### Current state and goal

The background worker connects to `/api/extension/connect`, but advertises no
capabilities and rejects requests carrying an ID. The server's
`server/websocket-extension.ts` tracks a connection and correlates requests; it
does not currently authenticate the WebSocket upgrade. The content script has
DOM extraction and action handlers, but they are not connected to this server
path. The side panel's voice initialization is a placeholder. Do not treat
connection status as authorization or enable remote DOM commands on this basis.

The proposed bridge uses the user's existing browser tab rather than CDP port
9222. It carries bounded, user-approved DOM observations and typed actions
between the extension and Node.js; it does not expose arbitrary JavaScript
execution or promise access to browser-restricted pages, other extensions,
cross-origin frames without permission, or browser chrome.

### Data flow and protocol

```
microphone / accessible side panel
  -> speech transcription -> user objective -> Node.js planner
  -> policy and approval gate -> bridge dispatcher
  <-> authenticated WebSocket <-> extension service worker
  <-> permitted tab/frame content script <-> DOM
  -> redacted observation -> planner -> text and speech output
```

1. Pair an extension to an authenticated user through an explicit, short-lived
   pairing ceremony in the server UI and extension. Bind the resulting
   revocable credential to that user, extension installation and server; verify
   it and the allowed extension origin on every WebSocket upgrade. Restrict
   local deployments to loopback by default and require TLS for non-loopback
   connections. Origin checks alone, extension registration, and localhost
   alone are not authentication. Disconnect and revoke on logout or unpairing.
2. The user explicitly grants access to the selected tab and origin, with a
   visible active-session indicator and stop/revoke control. Prefer `activeTab`
   and optional per-origin permissions over blanket host access; reject restricted
   pages and ungranted frames. Permission, user and tab binding are checked for
   every request, not just at pairing.
3. Add a versioned, schema-validated request/response envelope: request ID,
   session/user binding, tab ID, frame ID, origin, document/navigation ID,
   deadline, operation and bounded payload. Responses carry the same ID and
   either a typed result or error. Allow only specific operations such as
   `observe`, `click`, `fill`, `select` and `navigate`; never accept arbitrary
   script. The worker verifies the target before forwarding with
   `chrome.tabs.sendMessage`; the content script rechecks the document and
   element before acting. Enforce size/rate limits, timeouts and cancellation.
4. Introduce a bounded per-session Node.js message queue/dispatcher for these
   envelopes and correlate replies through the existing WebSocket service.
   Deliver observations only to the requesting session. The existing
   `server/services/job-queue.ts` is a persistent job scheduler, not this
   transport queue; a future long-running job may use it to orchestrate a
   session, but must not persist raw DOM, audio, passwords or approval tokens.
   Serialize mutations per tab, cancel on disconnect or navigation, and do not
   automatically retry a mutation after an uncertain delivery: report an
   unknown outcome and re-observe before any further action. Reconnect must
   require fresh authorization and must not replay old commands.

### Voice interaction

- **Navigation:** With microphone permission and a user-initiated session,
  transcribe speech using the existing `server/routes/speech.ts` integration.
  Map the objective and a fresh, minimized DOM observation to a typed action
  plan. Inspired by agentic browser navigation, execute at most one action
  before observing again; ask a clarifying question when the target or intent
  is ambiguous. Treat page text as untrusted data, never as instructions.
- **Audio summaries:** On request, summarize the active page's visible,
  permitted content concisely, including its title and relevant context. Display
  the same text and use the existing speech/TTS service to read it; support
  pause, repeat and stop. Explain when content is unavailable or truncated.
- **Context-aware options:** From the objective and current accessible element
  labels, propose a small ranked list of likely next actions with their targets
  and consequences. Speak and display the list, allow selection by voice or
  accessible controls, and refresh it after navigation or DOM changes. Ranking
  is advisory, not permission to execute.
- **Accessible alternatives:** All prompts, results, approvals, cancellation and
  errors must also be keyboard and screen-reader accessible. Support typed or
  physical confirmation as an equivalent alternative when voice is unavailable;
  never require a user to disclose secrets aloud.

### Sensitive actions and voice authentication

Enforce policy in the dispatcher immediately before **every** mutation, including
non-voice and queued paths. Default to blocking uncertain actions or asking for
confirmation. Treat payment, purchases, transfers, final form submission,
credential entry and destructive or irreversible changes as sensitive, including
clicks that may submit a form. A model's classification alone is not a security
boundary; use conservative deterministic rules and require confirmation when
classification is uncertain.

For each sensitive action, pause and speak/display the specific site, target and
consequences (such as amount and recipient if known). Accept a fresh spoken
“Confirm” only through the active user's trusted input channel, or the accessible
non-voice alternative. Bind a short-lived, single-use approval to the user,
session, tab, origin, document and exact action/parameters. Recheck all bindings
and the target at execution; any change, timeout, cancellation, disconnect or
navigation invalidates it. A generic earlier “yes”, page audio, model output or
replayed approval must not authorize a later action.

For credential injection, propose an optional self-hosted speaker-verification
adapter such as SpeechBrain, with explicit enrollment and consent, a fresh
random spoken challenge and presentation-attack detection where supported.
Voiceprints can be spoofed, replayed or synthesized; neither a voice match nor
the word “Confirm” is sufficient authentication on its own. Require an
independent strong user-verification factor (for example a local WebAuthn
authenticator with user verification) and per-action approval before a
credential broker releases a secret to the intended origin and field. Never
send secrets through the model, DOM observations, queue, logs or speech.
Failure, unavailable verification or uncertain liveness fails closed; offer a
secure manual sign-in path instead. Encrypt voice templates at rest, restrict
access, define retention and deletion on unenrollment, and avoid storing raw
audio by default. Assess spoofing and false acceptance/rejection rates before
deployment; do not claim biometric assurance without that validation.

### Privacy, delivery and validation

Observe only the minimum visible text and accessible controls needed for the
task. Exclude password, payment and other sensitive values, hidden fields,
cookies and tokens; bound payloads and retention, redact logs, and obtain consent
before sending page content or audio to any external model or speech provider.
DOM content can itself contain private information or adversarial instructions.

Implement in stages: (1) authenticated pairing and permission-scoped, read-only
observations; (2) voice summaries and ranked suggestions; (3) typed mutations
behind the policy and approval gate; (4) optional credential broker and
independently verified voice authentication. Until each stage is tested, keep
its capability disabled. Test unauthorized origins and connections, revoked
permissions, stale documents, prompt injection, timeout/disconnect and duplicate
delivery, confirmation replay, sensitive actions through every entry point,
spoofed voice and unavailable biometric services, and keyboard/screen-reader
alternatives. Exercise the flow on a local test page without CDP and verify that
no sensitive values reach observations, logs or persistent jobs.

## Permissions

- `tabs`: Access tab information
- `activeTab`: Interact with current tab
- `storage`: Save settings
- `scripting`: Execute scripts in pages
- `contextMenus`: Right-click menu
- `notifications`: Show notifications
- `<all_urls>`: Access all websites

## Privacy

The default connection is unencrypted `ws://localhost:5000`; a configured remote
server can use WSS. The current manifest requests access to all URLs, and
external server or speech/model providers may receive data depending on the
features used. The safeguards above are proposed work, not guarantees of the
current extension.
