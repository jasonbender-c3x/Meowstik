# Verified migration and change history

This is a concise reconstruction from Git history and the current tree. Dates
and claims below are limited to what the referenced commits or paths verify;
interpretive context is marked as such.

## Public site foundation

- **2026-12-13 — current worktree**: added the initial GitHub Pages landing
  page and Galatea exhibits under `docs/index.md` and `docs/exhibits/`.
  These pages distinguish the implemented Meowstik proof of concept from the
  forward-looking Galatea product direction.

## Current refactor checkpoint

- **2026-12-11 — `3b4f56f`**: checkpointed the large workspace/MCP/extension
  refactor. The commit removed several client pages and expanded the MCP
  registry/client, prompt-composer route, local control pages, and extension
  wiring. The current tree and package files are the authority for exact scope.
- **2026-12-13 — `aaf6f29` (current branch tip)**: the current worktree removes
  `client/src/pages/collaborate.tsx`, `client/src/pages/install.tsx`,
  `client/src/pages/proposal-desktop-collaboration.tsx`, `desktop-app/`,
  `server/routes/desktop.ts`, `server/services/desktop-relay-service.ts`,
  `server/websocket-desktop.ts`, and `scripts/launch_desktop.sh`, while adding
  `server/services/native-browser-session.ts` and its tests. This is verified
  by the branch diff; it is not yet a separate historical release.

## Earlier verified milestones

- **2026-05-04 — `68f85ba`**: live mode was integrated into the main chat.
- **2026-05-20 — `5d2d451`, `394ef6b`**: Prompt Composer API/page was added and
  then expanded for system-prompt introspection and editing.
- **2026-05-20 — `020896a`**: live mode and top issue regressions were fixed.
- **2026-05-21 — `db6e275`**: Twilio flows were documented and follow-up
  integration work landed. The backend Twilio routes/services remain active,
  while the client communications page is removed in the current tree.
- **2026-05-22 — `63cef53`**: local project control pages and recall were added.
- **2026-03-17 — `161dec5`**: RAG, knowledge ingestion, and kernel code was
  removed. The active context path is prompt composition plus recall and
  summarization services.
- **2026-02-13 — `3ccf4cf`**: Replit authentication was replaced by Google OAuth.
- **2026-02-04 — `d575576`**: Twilio Media Stream WebSocket support was added.
- **2026-02-03 — `9b971e8`**: Google Drive tool permissions and search logic
  were corrected.

## Reading older material

Older pages may describe the former desktop collaboration, Install/Agents UI,
RAG, Replit-era deployment, or experimental MCP designs. They are retained for
context only and must not be used as current setup instructions. Active docs
describe the replacement paths and current files.
## 2026-04-04

- Added the tracked `!SYNC/Galatea/` and `!SYNC/meowstik/` shared-document
  layout.
- Added dry-run-first setup and bidirectional sync scripts with pre-sync
  snapshots.
- Added a static public document hub under `docs/library/`.

