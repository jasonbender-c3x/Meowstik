# Architecture

Thought bucket capture is an explicit, authenticated `/api/thoughts` flow.
Submitted text is sent to Vertex AI for itemization, then the original source
and owner-scoped bucket items are stored together in SQLite. The list only
joins sources belonging to the current user; it does not create GitHub issues.
Apply schema updates with `pnpm run db:push` before using the feature.

Meowstik uses a hub-and-spoke architecture. The **server** is the single orchestration point — it runs the AI inference pipeline, dispatches tool calls, manages state, and coordinates all connected agents.

---

## System Overview

```mermaid
graph TD
    User[User] <--> Client[Web Client\nReact + Vite]
    Client <-->|"REST + SSE"| Server[Meowstik Server\nExpress + Node.js]

    subgraph "Server Core"
        Server --> Gemini[Google Gemini AI]
        Server --> TTS[Google Cloud TTS\nChirp3-HD]
        Server --> ElevenLabs[ElevenLabs TTS\noptional personas]
        Server --> LocalTTS[Optional Piper CPU TTS]
        Server --> DB[(SQLite Database\nbetter-sqlite3 + Drizzle ORM)]
        Server --> Memory[logs/Short_Term_Memory.md\nFile-based session memory]
        Server --> Dispatcher[Tool Dispatcher\nserver/services/tool-dispatcher.ts]
        Server --> Feedback[Feedback API\n/api/feedback]
        Server --> JIT[JIT Tool Context API\n/api/jit/*]
        Server --> Cron[Cron Scheduler\nserver/services/cron-scheduler.ts]
    end

    subgraph "Agents"
        Server <-->|"WebSocket endpoints"| Desktop[Desktop Collaboration Client]
        Server <-->|"WebSocket"| Extension[Browser Extension\nbrowser-extension/]
    end

    DesktopApp[Electron launcher\ndesktop-app/] --> Server

    subgraph "External"
        Server <-->|"SMS/Voice"| Twilio[Twilio]
        Server <-->|"SSH"| SSH[SSH Gateway\nRemote Servers]
        Server --> GWorkspace["Google Workspace\nGmail · Calendar · Drive · Docs · Sheets"]
        Server --> GitHub["GitHub API\nPRs · Issues · Commits"]
        Server --> Search["Web Search\nExa + Google CSE"]
    end

    Desktop --> LocalOS["Local OS\nScreen · Mouse · Keyboard"]
    Extension --> Browser["User's Browser\nTabs · DOM · Forms"]
```

---

## Request Lifecycle

The MCP Inspector uses `/api/mcp-inspector` separately from the chat tool
dispatcher. The API requires an authenticated administrator, uses CSRF
protection for discovery and execution, and exposes only registered server
metadata. It delegates to the existing server-side MCP clients; tool arguments
and results are not persisted by the inspector. MCP servers may have shared
state and credentials and can perform external or local actions.

Every chat message goes through this pipeline:

```mermaid
sequenceDiagram
    participant U as User
    participant C as Client (React)
    participant S as Server
    participant G as Gemini
    participant D as Tool Dispatcher

    U->>C: Send message
    C->>S: POST /api/chats/:id/messages
    S->>S: Load history and attachments; compose prompt
    S->>G: Prompt + Gemini function declarations
    G-->>S: Stream: text chunks + tool calls
    S-->>C: SSE: token stream
    loop For each tool call
        S->>D: executeToolCall(toolCall)
        D-->>S: Tool result
        S-->>C: SSE: tool_call_start / tool_call_success
        S->>G: Tool result → continue generation
    end
    S->>S: Persist messages and tool-call records
    S-->>C: SSE: done
```

The chat handler selects request-scoped declarations through
`getJitToolDeclarations` in `server/gemini-tools-guest.ts` and dispatches calls
through `server/services/tool-dispatcher.ts`. The separate `/api/jit/*`
endpoints also expose predictions and compressed manifests.

Optional model-authored next-turn bridge blocks are filtered incrementally from
chat text before streaming and persistence. Valid lines are sent in the final
event and held only in the browser's per-chat, single-use, five-minute cache.
On the next send, speech uses the existing TTS queue and is interrupted when
non-thinking response text or audio arrives. Thinking text remains visible but
does not interrupt the bridge or enter streamed speech.

Route registration is split by domain. `server/routes.ts` installs the
non-blocking `checkAuthStatus` middleware before registering the chat, debug,
and utility route groups; the modular API router is mounted afterward.
`server/routes/chats.ts` owns chat CRUD, message metadata, and SSE handling.
Context projection, Gemini stream collection, and message persistence with
recall ingestion are factored into `chat-context.ts` and `chat-pipeline.ts`.
Tool execution still sits in the SSE handler because it interleaves dispatcher
calls with stream events, speech delivery, and continuation-loop state.

`server/routes/debug.ts` owns client error reporting and debug/LLM endpoints.
The persistent LLM list remains registered before the `:id` route, preserving
its prior matching and access behavior. The otherwise-shadowed statistics
endpoint is now registered before `:id` and requires an authenticated
administrator, matching the MCP inspector's role check;
no access policy was changed for the other debug handlers. Duplicate cleanup
registration was removed while retaining the previously active `daysOld`
parameter behavior.

Google Workspace API mounts are grouped, in their original order, by
`server/routes/workspace.ts`. JIT, codebase analysis, browser loading, and
documentation serving are grouped in `server/routes/utility.ts`; their paths
and registration order are unchanged.

`checkAuthStatus` attaches a user ID but does not itself enforce resource
ownership. Existing chat routes that address a chat by ID do not check that
the chat belongs to the authenticated user. Guest chats have nullable owners
and no per-session owner key, so this route split does not add incomplete
ownership checks that would either break guest access or treat all guests as
isolated. Do not interpret this refactor as establishing per-chat ownership
authorization.

## Domain Search Flow

Authenticated users can submit a domain to `POST /api/domains/search` from the
`/domains` page. The server validates and normalizes the name, queries public
RDAP registration data, and—when `GODADDY_API_TOKEN` is configured—requests
GoDaddy availability, valuation, and available alternatives. Provider failures
are reported independently so RDAP results remain useful when GoDaddy is
unavailable. The `domain_search` Gemini/JIT tool uses the same service; neither
path registers domains or exposes RDAP registrant contact data.

Read to Me sends narration text to `/api/speech/tts`. The client decodes the
returned audio and uses the AudioContext playback clock and decoded duration to
estimate word timing from syllable counts. No alignment timestamps are returned
by the provider or sent to the server.

The experiments arena is separate from chat: the browser sends one authenticated,
CSRF-protected and rate-limited request per turn to `/api/experiments/turn`.
The experiment CSRF token endpoint is excluded from the service-worker cache.
The server validates bounded prompt and transcript data and calls Vertex AI
without tools, chat history, or persistent experiment storage. The browser
alternates the two configurations and stops after the requested turn limit or
when the user stops it; an already submitted provider request may still finish.

Google Cloud Chirp 3 HD audio remains the primary voice path. If a client needs
fallback speech, it can request optional Piper synthesis from the Meowstik
server; Piper runs on that server's CPU, and the client falls back to browser
Web Speech when Piper is not configured or synthesis fails.

Chat voice input records locally with `MediaRecorder` while browser
`SpeechRecognition` provides an editable draft and detects wake/send phrases.
Five-minute recording segments are held in the browser and uploaded to
`POST /api/speech/transcribe` only when the user stops recording or sends a
voice turn. The authenticated server route applies a per-IP rate limit and a
10 MB per-segment bound before batch Gemini transcription; it does not persist
the audio. A separate
pluggable trigger-monitor interface watches for short playback commands, with
browser `SpeechRecognition` as the default implementation.

---

## Directory Structure

```
Meowstik/
├── server/                     # Express backend (port 5000)
│   ├── index.ts                # App entry point
│   ├── routes.ts               # Middleware and route-group registration
│   ├── routes/                 # Domain route modules
│   │   ├── chats.ts            # Chat CRUD and streaming
│   │   ├── chat-context.ts     # Context window and Gemini history projection
│   │   ├── chat-pipeline.ts    # Stream collection and persistence/recall stage
│   │   ├── debug.ts            # Client errors and diagnostics
│   │   ├── utility.ts          # JIT, codebase, browser, and docs endpoints
│   │   └── workspace.ts        # Google Workspace API mounts
│   ├── storage.ts              # Database abstraction (Drizzle ORM)
│   ├── db.ts                   # SQLite connection
│   ├── gemini-tools.ts         # Tool declarations for Gemini function calling
│   ├── integrations/           # Third-party service connectors
│   │   ├── expressive-tts.ts   # Google Cloud TTS (Chirp3-HD)
│   │   ├── voice-synthesis.ts  # Provider selection and ElevenLabs personas
│   │   ├── gemini-live.ts      # Gemini Live streaming API
│   │   ├── gmail.ts            # Gmail API
│   │   ├── google-calendar.ts  # Calendar API
│   │   ├── google-drive.ts     # Drive API
│   │   ├── google-docs.ts      # Docs API
│   │   ├── google-sheets.ts    # Sheets API
│   │   ├── google-contacts.ts  # People API
│   │   ├── github.ts           # GitHub Octokit
│   │   ├── twilio.ts           # Twilio SMS/Voice
│   │   ├── web-search.ts       # Google + Exa search
│   │   └── ...
│   └── services/               # Core business logic
│       ├── tool-dispatcher.ts  # Executes Gemini tool calls
│       ├── summarization-engine.ts  # Conversation/feedback summarization
│       ├── jit-tool-protocol.ts    # JIT tool-category prediction/context
│       ├── prompt-composer.ts      # Assembles LLM context
│       ├── cron-scheduler.ts       # Scheduled task runner
│       ├── computer-use.ts         # Vision-based desktop automation
│       ├── ssh-service.ts          # SSH session management
│       └── ...
├── client/                     # React frontend (Vite)
│   ├── src/pages/              # Route pages
│   ├── src/components/         # UI components
│   └── src/hooks/              # React hooks
├── shared/                     # Shared types between server + client
│   ├── schema.ts               # Backwards-compatible schema barrel
│   └── schema/                 # Domain tables, Zod schemas, and types
│       ├── users.ts
│       ├── chats.ts
│       ├── tasks.ts
│       ├── media.ts
│       ├── integrations.ts
│       ├── constants.ts
│       └── index.ts            # Drizzle schema and public re-exports
├── desktop-app/                # Electron desktop application
├── browser-extension/          # Chrome extension
├── vscode-extension/           # VS Code extension
├── prompts/                    # LLM system prompt fragments
│   ├── personality.md          # Character + communication style
│   ├── core-directives.md      # Operational instructions
│   └── tools.md                # Tool usage instructions
└── docs/                       # This documentation
```

---

## Database Schema (Core Tables)

```mermaid
erDiagram
    users ||--o{ chats : owns
    chats ||--o{ messages : contains
    messages ||--o{ attachments : has
    messages ||--o{ feedback : rated_by
    chats ||--o{ conversation_summaries : summarized_in
    messages ||--o{ tool_call_logs : triggers
    messages ||--o{ llm_usage : tracked_by
    users ||--o{ user_branding : customizes

    chats {
        text id PK
        text title
        text userId FK
        timestamp createdAt
        timestamp updatedAt
    }
    messages {
        text id PK
        text role "user | assistant | system"
        text content
        timestamp createdAt
    }
    feedback {
        text id PK
        text messageId FK
        text chatId FK
        text rating "positive | negative"
        json categories
        json likedAspects
        json dislikedAspects
        text freeformText
        text promptSnapshot
        text responseSnapshot
        timestamp createdAt
    }
    conversation_summaries {
        text id PK
        text chatId FK
        text summary
        json keyTopics
        text sentiment
        text modelUsed
        timestamp createdAt
    }
    tool_call_logs {
        text id PK
        text chatId FK
        text messageId FK
        text toolType
        text status
        json request
        json response
        integer duration
        timestamp createdAt
    }
```

---

## JIT Tool Protocol

`server/services/jit-tool-protocol.ts` predicts tool categories and builds a
compressed tool manifest filtered to those categories. The API is exposed by
`POST /api/jit/predict`, `POST /api/jit/context`, and `GET /api/jit/examples`.
Prediction first checks query keywords; if none match, it can ask Gemini when
`GEMINI_API_KEY` is configured. The JIT endpoints are available to callers but
are not wired into the standard chat request lifecycle above. If prediction
falls back to the `general` category, the context builder returns the full
manifest rather than a reduced general-only tool list.

## Prompt Assembly

`server/services/prompt-composer.ts` separates system instructions from changing request context:

1. System instructions: agent identity, core directives, personality, tool and verbosity instructions
2. The active user's default/active user-agent personality and prompt overrides, when configured
3. User-side context: environment and current time, memory, execution attention, to-dos, recall, family context, and thoughts forward
4. Conversation history, client errors, and attachments remain in message contents, not system instructions

Branding is applied to the core directives and personality text; tool instructions
are inserted without branding so repository-specific tool identifiers remain fixed.

## Feedback and summarization

The feedback UI submits ratings and comments to `POST /api/feedback`. The route
validates the payload and stores it; `GET /api/feedback` and
`GET /api/feedback/stats` expose records and aggregate counts. This is a
collection/reporting path, not an automatic code-improvement loop.

`server/services/summarization-engine.ts` contains conversation summarization
functions that use Gemini and persist conversation summaries. It also defines
`summarizeFeedbackBatch`, which returns extracted patterns but does not persist
them. These functions are not called by the normal chat or feedback route paths.
There is no current `server/services/evolution-engine.ts` or server
`/api/evolution/*` route to turn feedback summaries into GitHub pull requests.

---

## Real-time Communication

The server uses **Server-Sent Events (SSE)** for streaming:

```
POST /api/chats/:id/messages
  → Response: text/event-stream

Events emitted:
  data: {"type": "token", "content": "..."} 
  data: {"type": "tool_call_start", "toolCallId": "...", "toolType": "..."}
  data: {"type": "tool_call_success", "toolCallId": "...", "duration": 123}
  data: {"type": "tool_call_failure", "toolCallId": "...", "error": "..."}
  data: {"type": "done"}
```

Desktop Agent and Browser Extension use **WebSockets** for bidirectional communication.

---

## Memory System

Meowstik has **two distinct memory layers** that serve different purposes:

### 1. Short-Term Memory (File-Based)

**Location:** `logs/Short_Term_Memory.md`  
**Managed by:** `server/services/prompt-composer.ts`

This is a human-readable markdown file loaded into user-side context on each turn, with long files truncated to recent lines. The AI can write to it (and other `logs/` files) to persist context across sessions.

```
logs/
├── Short_Term_Memory.md   ← main memory file, injected into every prompt
├── STM_APPEND.md          ← AI writes here; auto-appended to STM and deleted
├── cache.md               ← thoughts-forward from last turn
└── *.md                   ← named log files (via `append` tool)
```

**How it works:**
1. On each request, `prompt-composer.ts` reads `Short_Term_Memory.md`
2. If `STM_APPEND.md` exists, its contents are appended to `Short_Term_Memory.md` and it is deleted
3. Both the memory and cache are included in user-side context

**What the AI stores here:** user preferences, ongoing tasks, names, facts the user wants remembered, session continuity notes.

### 2. Conversation Summaries (Database)

**Location:** `conversation_summaries` table in SQLite  
**Managed by:** `server/services/summarization-engine.ts`

Structured AI-generated summaries produced when the summarization functions are
called. They are stored separately from prompt memory and are not automatically
fed into live prompts or a feedback-analysis pipeline.

| Layer | Purpose | Storage | Injection point |
|-------|---------|---------|-----------------|
| Short-Term Memory | Session context, user facts | `logs/Short_Term_Memory.md` | Every prompt |
| Conversation Summaries | Conversation recap | SQLite `conversation_summaries` | Not automatically injected |
