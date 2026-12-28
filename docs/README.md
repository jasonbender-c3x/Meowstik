# Meowstik Documentation

> **Current implementation guide — verified against the repository on 2026-12-15.**

Meowstik is a Node.js/TypeScript assistant application. Its Express server serves the
React client, calls Gemini for chat and function calling, dispatches tools, and stores
application data in SQLite. Capabilities and integrations vary by implementation;
see the code-linked references below rather than treating proposals as shipped behavior.

## Documentation Index

| Document | What it covers |
|----------|---------------|
| [QUICK_START.md](./QUICK_START.md) | Local setup |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Implemented request flow, JIT endpoints, and feedback handling |
| [DISTRIBUTED_KIOSK_NETWORK.md](./DISTRIBUTED_KIOSK_NETWORK.md) | Proposed LAN master/subordinate kiosk architecture |
| [FEATURES.md](./FEATURES.md) | Feature inventory and implementation status |
| [INTEGRATIONS.md](./INTEGRATIONS.md) | External service integrations |
| [ROADMAP.md](./ROADMAP.md) | GitHub roadmap policy and navigation |
| [roadmap.yml](./roadmap.yml) | Machine-readable GitHub roadmap source configuration |
| [Agent instructions](../AGENTS.md) | Repository instructions for coding agents |
| [Contributing](../CONTRIBUTING.md) | Human contributor workflow |
| [Personality curation](../prompts/README.md#curating-a-personality-pack-from-social-media) | Consent-based personality reference preparation |
| [Copilot instructions](./copilot/index.md) | Repository-specific coding guidance |
| [Agent skills / playbooks](./agent-skills/README.md) | Operational playbooks for AI agents: fleet, Meowstik development, safety, morning routines |

Start with the quick start for setup. Older proposals, implementation notes, and
superseded setup guides are retained under [archive/](./archive/),
[archive/legacy/](./archive/legacy/), and [historical/](./historical/); they are
not descriptions of the current runtime.

## Current system at a glance

```text
React client ── REST / SSE ──> Express server ──> Gemini
                                    │                │
                                    │                └─ function calls
                                    ├─ tool dispatcher
                                    ├─ SQLite (better-sqlite3 + Drizzle)
                                    ├─ feedback API
                                    └─ separate JIT tool-context API
```

The chat path uses Gemini function declarations from `server/gemini-tools.ts`
and executes calls through `server/services/tool-dispatcher.ts`. The JIT protocol
is exposed through `/api/jit/*`; it currently does not select tools in the normal
chat request path. Feedback is accepted and stored through `/api/feedback`.
There is no active automatic feedback-to-GitHub-PR or source self-modification
pipeline in the current server.

## Runtime stack

| Layer | Implementation |
|-------|----------------|
| Backend | Node.js (>=20), Express 4, TypeScript |
| AI | Google Gemini through `@google/genai` |
| Database | SQLite through `better-sqlite3` and Drizzle ORM |
| Frontend | React 19, Vite, Tailwind CSS |
| Chat streaming | Server-Sent Events (SSE) |

For code-level detail and the verified data flow, see [Architecture](./ARCHITECTURE.md).
