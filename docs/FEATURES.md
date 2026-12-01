# Features

Current feature set of Meowstik as it exists today.

---

## ✅ Chat & Agentic Loop

**Status: Active**

The core loop: user sends a message → Gemini generates a response with optional tool calls → tools execute in parallel → results fed back → Gemini continues. This loop runs until `end_turn` is called.

- Streaming responses via SSE
- Multi-turn conversation history
- Message attachments (images, files)
- Tool call visibility (UI shows each tool executing with timing)
- Structured response parsing

---

## ✅ Voice Synthesis — Google Cloud TTS (Chirp3-HD)

**Status: Active**

High-quality voice output using Google's 2025 Chirp3-HD neural voices. See [TTS.md](./TTS.md) for full documentation.

- 10 HD voices: Kore (default), Puck, Charon, Fenrir, Aoede, Leda, Orus, Zephyr, Schedar, Sulafat
- Expressive style tags: `[style: cheerful]`, `[style: sad]`, `[style: tense]`, etc.
- Plain text input — no SSML required
- `say` tool: AI can trigger voice output mid-conversation

---

## ✅ Voice Lab

**Status: Active**

UI at `/voice-lab` for previewing all available voices in real time. Users can:
- Listen to each voice with a test phrase
- Set their preferred default voice
- Preferences persisted per-user in `user_branding` table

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

Persistent memory stored in `logs/Short_Term_Memory.md` and managed by `server/services/prompt-composer.ts`. Injected into the system prompt on every turn so the AI always has session context.

- AI appends to `logs/STM_APPEND.md`; `prompt-composer.ts` auto-merges it into the main memory file
- `logs/cache.md` holds "thoughts forward" from the previous turn
- Named log files via `append` tool (e.g., `logs/execution.md`, `logs/thoughts.md`)
- Human-readable — memory can be directly edited by the user

---

## ✅ Recall Layer

**Status: Active**

SQLite-backed recall retrieval that stores useful prior context and injects a bounded **Relevant Recall** section into prompts.

- Indexes user messages, AI replies, text attachments, and conversation summaries
- Chunks stored content into a lightweight FTS-backed retrieval layer inside SQLite
- Runs schema bootstrap at runtime so recall persists without destructive migration drift
- Keeps prompt recall bounded so context stays useful instead of flooding the model

---

## ✅ Summarization Engine

**Status: Active** — See [SUMMARIZATION_ENGINE.md](./SUMMARIZATION_ENGINE.md)

Compresses conversations and feedback batches into structured summaries using Gemini 2.0 Flash. These summaries feed the Evolution Engine's pattern analysis.

- `summarizeConversation(chatId)` — 2-3 sentence summary + key topics + sentiment
- `summarizeFeedbackBatch(items)` — patterns, common issues, improvement areas
- `getOrCreateSummary(chatId)` — cached, checks DB before generating
- Results stored in `conversation_summaries` table

---

## ✅ Evolution Engine

**Status: Active** — See [EVOLUTION_ENGINE.md](./EVOLUTION_ENGINE.md)

Closes the feedback loop:
1. Collects user feedback from database
2. Runs `summarizeFeedbackBatch` for AI-extracted patterns
3. Combines with structural analysis (low-rated categories, disliked aspects)
4. Sends patterns to Gemini for improvement suggestions
5. Creates a GitHub PR with analysis report and suggestions
6. Tags `@copilot` to trigger automated implementation review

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
- Outbound AI calling via owner tool calls and the Communications page AI Call dialog — AI handles the full conversation from a mission prompt
- Voicemail transcription and storage
- Communications history automatically seeds local SQLite tables from Twilio if the local store is empty
- All messages stored in `sms_messages` + `call_conversations` tables

---

## ✅ Chat / Voice Interaction Polish

**Status: Active**

- Chat input now stops browser dictation as soon as a message is sent
- Voice input stays disabled while Meowstik is actively speaking, preventing feedback-loop transcription
- Long code blocks and technical tool output wrap in the chat UI instead of forcing horizontal overflow
- JSON and urlencoded request bodies now allow payloads up to 50MB for large screenshots and attachments

---

## ✅ Read to Me

**Status: Active**

A voice-first page summarizer at `/read-to-me` for turning public articles into a short listenable brief.

- Accepts a public URL and fetches it server-side with local/private-network blocking
- Extracts article text with Mozilla Readability instead of reading site chrome, nav, and footer noise
- Summarizes the page with Gemini 2.0 Flash into a spoken-friendly brief plus key points
- Plays the summary back through the existing HD TTS route so the result is actually readable aloud
- Includes an extracted-text preview so users can see what content Meowstik decided to summarize

---

## ✅ Runtime / Processes

**Status: Active**

A local platform runtime page at `/runtime` for managing persistent development services and background process health.

- Define named local services with a command, working directory, port, and optional health check
- Start, stop, restart, edit, and remove managed services from the UI
- Track recent stdout/stderr tail output per service without dropping into a shell first
- Inspect current listening TCP ports and see which ones belong to managed services
- Monitor the agent job dispatcher and worker pool from the same page, with a direct jump to Terminal for raw shell access

---

## ✅ Secrets / Environment

**Status: Active**

A local environment-management page at `/environment` for managing Meowstik's owner-visible secrets and runtime configuration without editing raw files by hand.

- Track common integration variables like Gemini, Google OAuth, Twilio, Browserbase, search backends, and custom keys from one page
- Store managed variables locally with explicit `server`, `runtime`, or `all` scopes
- Generate a local overrides env file for server-scoped settings and flag when Meowstik needs a restart to pick them up
- Inject runtime-scoped variables into newly started managed services and warn when existing services are stale
- Keep values masked by default while still allowing the owner to reveal managed entries on demand

---

## ✅ Logs

**Status: Active**

A local logs page at `/logs` for inspecting Meowstik app logs, managed runtime output, configured log files, and saved LLM IO captures from one place.

- Poll and inspect recent runtime stdout/stderr/system output for every managed service
- Tail explicitly configured service log files, but only when they resolve inside that service's working directory
- Surface app debug-buffer logs and structured orchestration events alongside runtime sources
- Browse saved debug IO markdown captures for recent LLM inputs and outputs without leaving the main app
- Filter the current source in-page and export the current captured slice for offline review

---

## ✅ Git

**Status: Active**

A local Git page at `/git` for tracking multiple local repositories, switching branches, reviewing diffs, and running the most common day-to-day Git actions from inside Meowstik.

- Track the current Meowstik workspace repo automatically and add other existing local repos by path
- Clone remote repositories into a chosen local target path and keep them available in a persistent tracked-repo list
- Inspect branch/upstream state, ahead/behind counts, remotes, recent commits, and changed files from one page
- Check out existing branches, create new branches from a chosen start point, and commit all current changes with an explicit message
- Pull with `--ff-only` and push non-interactively with safe upstream detection so the UI fails fast instead of hanging on credential prompts

---

## ✅ Publishing

**Status: Active**

A local publishing page at `/publishing` for building and launching tracked repos while keeping Git, Runtime, Logs, and Environment in one workflow.

- Detects `pnpm`, `yarn`, or `npm` from repo lockfiles and picks launch scripts in the order `preview` -> `start` -> `dev`
- Persists the linked runtime service per repository instead of guessing from the current working directory
- Surfaces a readiness checklist that links directly into Git, Runtime, Environment, and Logs
- Supports a zero-dependency starter website scaffold under `projects/meowstik-template-site`

---

## ✅ Deployments

**Status: Active**

A local deployments page at `/deployments` for release history, rollback, and re-activation of previously launched revisions.

- Records successful launches into capped per-repo deployment history stored alongside publishing state
- Shows the active revision, launch script, preview links, and linked runtime/log context
- Supports rollback through `git-manager`, including stopping the active service before checkout and rebuild/relaunch
- Blocks rollback or re-activation when tracked changes are present, while allowing untracked files to remain

---

## ✅ Networking & Tunnels

**Status: Active**

A local networking page at `/networking` for exposing the Meowstik server or a managed runtime service through an auto-detected tunnel backend.

- Detects supported local tunnel backends (`cloudflared`, `ngrok`) and shows whether each one is installed and authenticated
- Treats the Meowstik server itself as a first-class tunnel target so Twilio and orchestration webhooks can reach local routes
- Persists tunnel session definitions locally while keeping live process state in memory, so restart does not fake a still-running tunnel
- Surfaces public base URL + webhook templates and lets Twilio/communications flows reuse the active tunnel URL when `BASE_URL` is unset

---

## ✅ Backups & Snapshots

**Status: Active**

A local backups page at `/snapshots` for creating restore points and intentionally restoring local state after mistakes or risky changes.

- Creates component-aware restore points for the SQLite database, managed environment state, runtime services, publishing state, networking state, tracked repository definitions, and clean repository revisions
- Restores repository code by checking tracked repos back out to the saved commit in detached HEAD mode, while warning that untracked files stay on disk
- Requires explicit confirmation for restores and flags database restores as restart-required so the SQLite file is reopened safely
- Stores restore points under `data/snapshots` with summary metadata so the page can list restore history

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

Full GitHub API access for the Evolution Engine and for user-initiated operations:
- Create/update files, branches, commits
- Create pull requests with agent attribution
- Add PR comments, tag `@copilot`
- List repos, issues, PRs
- Used by the Evolution Engine to propose improvements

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

---

## ✅ Live Mode (Gemini Live API)

**Status: Active**

Real-time voice conversation using Gemini's Live API:
- Microphone input with silence detection
- Streaming bidirectional audio
- Low-latency responses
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
- Evolution Engine uses the user's GitHub signature for attributed PRs

---

## ✅ HTTP Tools

**Status: Active**

Make arbitrary HTTP requests from within a conversation:
- `http_get`, `http_post`, `http_put`, `http_patch`, `http_delete`
- Custom headers support (for API keys, Authorization, etc.)
- Useful for calling any third-party API

---

## ✅ JIT Tool Loading

**Status: Active**

Just-in-time tool selection (`server/services/jit-tool-protocol.ts`):
- Predicts which tools are likely needed for each message
- Loads only that subset into the Gemini context window
- Keeps prompts lean and fast, especially for non-tool conversations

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
