# Features

Current feature set of Meowstik as it exists today.

---

## Thought buckets

Signed-in users can open **Thought buckets** from the chat sidebar, submit a wall
of text, and search the resulting itemized thoughts by item, bucket, or original
message. Each item expands to the original submitted message. The classifier
uses the seed domains and may suggest new ones; it can make mistakes.
Submission sends the text to Vertex AI. It does not process chat automatically
or create GitHub issues; the user reviews and triages items.

---

## Experiments Arena

The authenticated `/experiments` page runs a temporary conversation between two
configurable system prompts. Set a topic, names, temperatures, and one to ten
alternating turns; stop the run at any time. The conservative and progressive
starter prompts are editable examples, not a scored contest: no winner is
automatically declared or guaranteed. The transcript stays in the page and is
cleared on a new run or reload. Each turn uses Vertex AI and may incur costs.

---

## MCP Inspector

Administrators can open `/mcp-inspector` from the sidebar, load the tools of a
registered MCP server, inspect descriptions and input schemas, and run a tool
with JSON arguments after acknowledging that it may perform actions. Results,
including tool errors, are shown as JSON. Discovery can start a local process;
some registered commands may download packages.

---

## ✅ Chat & Agentic Loop

**Status: Active**

The core loop: user sends a message → Gemini generates a response with optional tool calls → tools execute in parallel → results fed back → Gemini continues. This loop runs until `end_turn` is called.

- Streaming responses via SSE
- A thinking indicator appears until the response starts. When voice is enabled,
  an optional context-aware bridge from the previous response may play first;
  it is single-use, expires after five minutes, and falls back to silence.
  Streaming thinking text remains visible while the bridge plays.
- Multi-turn conversation history
- Message attachments (images, files)
- Tool call visibility (UI shows each tool executing with timing)
- Structured response parsing
- Turn-limit awareness: the configured conversation context size is sent with each request,
  shown in the chat header, and the model receives remaining agentic-loop/tool budgets.
  Near-limit responses prompt the model to stop safely and summarize rather than being
  silently truncated.

---

## ✅ Voice Synthesis — Google Cloud TTS and ElevenLabs

**Status: Active**

High-quality voice output using Google's 2025 Chirp3-HD neural voices. See [TTS.md](./TTS.md) for full documentation.

- 10 HD voices: Kore (default), Puck, Charon, Fenrir, Aoede, Leda, Orus, Zephyr, Schedar, Sulafat
- Expressive style tags: `[style: cheerful]`, `[style: sad]`, `[style: tense]`, etc.
- Plain text input — no SSML required
- `say` tool: AI can trigger voice output mid-conversation
- Optional ElevenLabs personas switch by style or per `say` call; configure
  their voice IDs and provider as described in [Integrations](./INTEGRATIONS.md#elevenlabs-tts-optional).
  Experimental mode can alternate characters; speech settings previews do not
  change the server's default provider.
- Optional local Piper CPU synthesis for client fallback speech; Web Speech remains the fallback when Piper is unavailable
- Read to Me shows its narration and approximately highlights the active word during generated audio playback. Timing is estimated from decoded audio duration and syllable counts, not provider timestamps or forced alignment; other speech surfaces do not yet highlight words.
- Chat speech honors the Settings page Text-to-Speech toggle, API/browser mode, and selected API voice
- Bridges use the same speech provider and may incur its normal synthesis latency
  and charges; they do not require another model request.
- Speech is split into sentence-sized audio requests instead of one response-sized file
- No fallback audio is generated: if HD speech generation or playback fails, the text remains in chat and nothing is spoken (browser speech is used only when explicitly selected as the TTS mode)
- Browser chat clients advertise streamed TTS handling so the server fallback is not duplicated for ordinary text responses

### GitHub CLI output speech

Completed local `gh ...` command results can be read from the terminal command
path instead of captured from screen pixels. Meowstik strips terminal control
sequences, splits the result into speech-sized chunks (multiline table rows
included), and sends it through the existing Chirp/API TTS path. A speech-safety
policy (`server/services/terminal-speech-policy.ts`) fails closed: only single
plain `gh` commands are spoken — credential-producing subcommands such as
`gh auth token`, env/secret dumps, and compound shell pipelines are never read
aloud, and sensitive tokens are redacted from spoken output. Interactive PTY
key echo is intentionally excluded from speech.

---

## ✅ Voice Lab

**Status: Active**

UI at `/voice-lab` for previewing all available voices in real time. Users can:
- Listen to each voice with a test phrase
- Set their preferred default voice
- Preferences persisted per-user in `user_branding` table

---

## ◐ Voice Input & Barge-In

The chat microphone records locally while browser speech recognition supplies
the immediate editable draft and watches for wake phrases (`"Hey Meowstik"` /
`"Hey Meowstic"`) and send phrases (`"send"` / `"send it"`). Stopping the
microphone or sending a dictated turn uploads the recording asynchronously to
Gemini for batch transcription; recordings rotate into five-minute local
segments, so long sessions do not depend on a long-lived streaming socket. The
segments remain in the browser until the user stops or sends, and each request
is bounded by the speech service's 10 MB audio limit and a per-IP request limit.
Cloud transcription requires a signed-in session; cloud failures preserve the
browser transcript in the editable draft. Audio is not stored by Meowstik.

While TTS is playing, a restartable browser speech trigger monitor recognizes
short `stop`, `pause`, `resume`, `skip`, `back`, `summarize`, and `explain`
commands. The monitor has a pluggable interface for a future host-local model;
only exact command phrases interrupt playback, reducing self-transcription of
ordinary TTS content. `skip` advances past the active speech item while
preserving queued speech; `stop` clears playback. `back`, `summarize`, and
`explain` interrupt playback; their follow-up requests are sent only when
prefixed by the wake phrase to avoid accidental requests from TTS echo.
Long-form audio is not uploaded until the user stops or sends the recording.
Gemini returns ordered speaker turns with consistent anonymous labels such as
`Speaker 1` and `Speaker 2` when distinct voices are present; the labels do not
identify real people.

---

## ✅ Expressive Voice Styles

**Status: Active**

The AI uses style tags embedded in text to control TTS tone. See [TTS.md](./TTS.md#expressive-styles).

```
[style: cheerful] I found the answer!
[style: sad] Unfortunately, the file was deleted.
[style: surprised] That's not something I expected to find.
```

---

## ✅ File-Based Short-Term Memory

**Status: Active**

Persistent memory stored in `logs/Short_Term_Memory.md` and managed by `server/services/prompt-composer.ts`. Included in user-side context on every turn so the AI has session context without changing the system prompt.

- AI appends to `logs/STM_APPEND.md`; `prompt-composer.ts` auto-merges it into the main memory file
- `logs/cache.md` holds "thoughts forward" from the previous turn
- Named log files via `append` tool (e.g., `logs/execution.md`, `logs/thoughts.md`)
- Human-readable — memory can be directly edited by the user

---

## ◐ Summarization utilities

**Status: Implemented functions; not automatically invoked** — See
[SUMMARIZATION_ENGINE.md](./SUMMARIZATION_ENGINE.md).

`server/services/summarization-engine.ts` provides:
- `summarizeConversation(chatId)` — generates and stores a conversation summary
- `summarizeFeedbackBatch(items)` — returns extracted patterns without storing them
- `getOrCreateSummary(chatId)` — returns a stored summary or generates one

There are no current callers in the chat or feedback request paths. In particular,
feedback summaries are not automatically analyzed or converted into code changes.

---

## ✅ Desktop Agent

**Status: Active** — See [AGENTS.md](./AGENTS.md)

Node.js agent that connects to the server via WebSocket and provides full OS control:
- Screen capture (screenshots + video stream)
- Mouse injection (click, move, scroll, drag)
- Keyboard injection (type text, press keys, modifiers)
- Global hotkey registration
- Tools: `computer_click`, `computer_type`, `computer_key`, `computer_scroll`, `computer_screenshot`

---

## ✅ Browser Extension

**Status: Active** — See [AGENTS.md](./AGENTS.md)

Chrome extension with a side-panel chat interface:
- Reads active tab URL and page content
- DOM manipulation
- Form filling
- Tab management
- Connects to server via WebSocket

---

## ✅ Twilio SMS & Voice

**Status: Active** — See [INTEGRATIONS.md](./INTEGRATIONS.md)

- Receive and reply to inbound SMS
- Send outbound SMS via `sms_send` tool
- Inbound call handling with AI receptionist (TwiML)
- Outbound AI calling via `call_make` tool — AI handles the full conversation
- Voicemail transcription and storage
- All messages stored in `sms_messages` + `call_conversations` tables

---

## ✅ Google Workspace Integration

**Status: Active**

Full read/write access to Google services via OAuth:

| Service | Tools |
|---------|-------|
| Gmail | `gmail_list`, `gmail_read`, `gmail_search`, `gmail_send` |
| Calendar | `calendar_list`, `calendar_events`, `calendar_create`, `calendar_update`, `calendar_delete` |
| Drive | `drive_list`, `drive_read`, `drive_search`, `drive_create`, `drive_update`, `drive_delete` |
| Docs | `docs_read`, `docs_create`, `docs_append`, `docs_replace` |
| Sheets | `sheets_read`, `sheets_write`, `sheets_append`, `sheets_create`, `sheets_clear` |
| Tasks | `tasks_list`, `tasks_create`, `tasks_update`, `tasks_complete`, `tasks_delete` |
| Contacts | `contacts_list`, `contacts_search`, `contacts_create`, `contacts_update` |

---

## ✅ GitHub Integration

**Status: Active**

GitHub API tools for repository operations:
- Create/update files, branches, commits
- Create pull requests and add comments
- List repos, issues, PRs

The current server has no automatic feedback-to-pull-request workflow.

---

## ✅ SSH Gateway

**Status: Active**

Persistent SSH sessions to remote servers:
- Connect to any SSH server with credentials
- Execute commands and stream output
- Manage multiple concurrent sessions
- `ssh` tool provides a 2-way terminal-like interface

---

## ✅ Web Search

**Status: Active**

Dual search backends:
- **Exa** (`exa_search`) — neural search engine, best for semantic queries
- **Google Custom Search** (`web_search`) — traditional keyword search

---

## ✅ Browser Automation (Puppeteer)

**Status: Active**

Headless browser via Puppeteer for web scraping and automation:
- `puppeteer_navigate` — load any URL
- `puppeteer_click` — click elements by CSS selector
- `puppeteer_type` — fill input fields
- `puppeteer_screenshot` — capture page visuals
- `puppeteer_evaluate` — run JavaScript in page context
- `puppeteer_content` — extract page HTML/text

---

## ✅ Cron Scheduler

**Status: Active**

Schedule recurring tasks using cron expressions:
- Parse and evaluate standard cron syntax
- Calculate next run times
- Trigger workflows on schedule
- Track consecutive failures
- Timezone support

---

## ✅ Computer Use (Vision-Based Desktop Automation)

**Status: Active**

Gemini-powered vision automation that analyzes screenshots to control the desktop:
- Takes a screenshot, analyzes it, determines where to click
- Works without explicit coordinates — just describe what to do
- Tools: `computer_screenshot` → `computer_click` / `computer_type` / `computer_key` / `computer_scroll`
- Playwright kiosk touch input converts submitted page coordinates into an absolute mouse move and left click.

---

## ◐ Machine Vision Polling — Evaluation

**Status: Proposed; no camera polling or emotional-state pipeline is implemented.**

On-demand object and environment checks could help users verify specific visible
conditions, such as whether objects remain on a table. They are feasible with
image-capable models, but a picture cannot establish that an entire room is clean:
occlusion, lighting, viewpoint, and subjective criteria require an **unknown**
result and human confirmation. Facial movements can be described, but expressions
do not reliably establish someone's internal emotional state. Do not treat them
as a diagnosis, fact, or basis for consequential decisions; ask the person instead.

Existing building blocks are narrower than this proposal:

- [`camera-service.ts`](../server/services/camera-service.ts) can fetch a snapshot
  from a hard-coded IP camera; the `camera` tool's snapshot action currently returns
  a URL, not an analyzed image.
- [`computer-use.ts`](../server/services/computer-use.ts) sends supplied desktop
  screenshots to Gemini for UI analysis. Its desktop-specific prompt, PNG handling,
  and response format are not a general camera analysis pipeline.
- [`desktop-relay-service.ts`](../server/services/desktop-relay-service.ts) retains
  desktop frames, but its `sendToVision` method currently only logs; it does not
  analyze them.

**Options:** Reusing Gemini's existing image API is the shortest prototype path,
but sends images to a third party and incurs network latency, usage costs, and
provider retention considerations. Local object-detection models can avoid image
egress and work offline, but require model distribution, hardware resources, and
validation for each environment. Neither option guarantees accurate results.
Start with a user-triggered, single-image object/environment check; compare
accuracy, latency, cost, and privacy before selecting a backend or adding polling.

**Implementation steps:**

1. Define observable, user-supplied criteria (for example, “no dishes on the
   table”), a source, and a response containing capture time, observations,
   uncertainty, and pass/fail/unknown. Never equate missing or stale frames,
   provider errors, or unparseable responses with a pass.
2. Add explicitly configured and authorized image sources and a provider interface.
   Adapt image MIME handling and validate bounded image sizes and structured
   responses; do not reuse the desktop prompt unchanged. Cloud processing must
   require explicit opt-in and disclose the provider and data handling.
3. If repeated checks are later requested, make them opt-in, bounded in frequency
   and duration, non-overlapping, and cancellable. Stop on revocation, disconnect,
   or expiry; report stale frames and failures instead of silently retrying forever.
4. Require authorization and informed consent for people and spaces captured,
   including bystanders. Show an active-capture indicator and stop control; avoid
   retaining images, results, face identifiers, or logs by default. Define deletion
   and access controls before enabling any storage. Restrict network sources to
   approved devices and prevent arbitrary URL fetching and credential leakage.
5. Test with consented images across lighting, viewpoints, and occlusion, including
   no-frame, stale-frame, timeout, malformed-output, authorization, cancellation,
   and provider-failure cases. Measure false passes and false alarms against
   human-labeled criteria. Keep facial-expression tracking separately opt-in and
   experimental; do not infer or persist emotional states from facial images.

---

## ✅ Live Mode (Gemini Live API)

**Status: Active**

Real-time voice conversation using Gemini's Live API:
- Microphone input with silence detection
- Streaming bidirectional audio
- Low-latency responses
- Uses Vertex AI's `gemini-live-2.5-flash-native-audio` model by default; Gemini 3 is opt-in for video-capable sessions
- Replacing a session ID closes its existing headed browser before launching a new one
- Available at `/live` route

---

## ✅ Todo System

**Status: Active**

Persistent task list with the `todo_*` tools:
- `todo_list`, `todo_add`, `todo_update`, `todo_complete`, `todo_remove`
- Stored in `todo_items` table per user
- Priority, category, tags, status tracking

---

## ✅ Database Tool Access

**Status: Active**

The AI can inspect and query its own database:
- `db_tables` — list all tables and columns
- `db_query` — run SELECT queries
- `db_insert` — insert rows
- `db_delete` — delete rows with WHERE

---

## ✅ Google OAuth + Persona Customization

**Status: Active**

- Google OAuth 2.0 login
- Per-user branding: custom display name, avatar, GitHub signature
- Stored in `user_branding` table

---

## ✅ HTTP Tools

**Status: Active**

Make arbitrary HTTP requests from within a conversation:
- `http_get`, `http_post`, `http_put`, `http_patch`, `http_delete`
- Custom headers support (for API keys, Authorization, etc.)
- Useful for calling any third-party API

---

## ◐ Domain Search

**Status: Active** — available at `/domains` for authenticated users.

- RDAP lookup displays the registrar and registry expiration date when published.
- Optional GoDaddy API access checks domain availability, estimates domain value, and suggests available alternatives with indicative registration and renewal prices.
- The suggested Afternic list price is an estimate, not a live seller asking price or guaranteed Buy Now offer. Broker links let users pursue a private sale; RDAP registrant contact data is not exposed.
- The read-only `domain_search` Gemini/JIT tool exposes the same lookup. Searches never register or purchase domains.

GoDaddy features require the server-side `GODADDY_API_TOKEN`; RDAP lookup does not. See [INTEGRATIONS.md](./INTEGRATIONS.md#domain-search--godaddy-and-rdap) for provider access and data limitations.

---

## ✅ JIT tool-context API

**Status: Active**

`server/services/jit-tool-protocol.ts` predicts tool categories from keywords,
falling back to Gemini prediction when no keyword matches and a Gemini API key is
available. Authenticated chat requests use request-scoped tool declarations;
`/api/jit/predict` and `/api/jit/context` also expose predictions and compressed
category-filtered manifests. Domain lookups are available in the `domains`
category.

---

## ✅ LLM Usage Tracking

**Status: Active**

Every LLM call is logged with:
- Input/output token counts
- Model used
- Duration
- Cost estimation
- Available via `/api/llm/usage`

---

## 🔧 Hardware Control (Stubs)

**Status: Stub / Experimental**

- `set_mood_light` — HP USB mood lighting device
- Arduino integration (`server/integrations/arduino.ts`)
- ADB Android device control (`server/integrations/adb.ts`)
- 3D printer (`server/integrations/printer3d.ts`)
- KiCad EDA (`server/integrations/kicad.ts`)
