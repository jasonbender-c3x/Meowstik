# Tools, Mounts & CLIs

Use native tool declarations for workspace/desktop actions and invoke installed CLIs directly via `terminal` when faster.

## Local Resources & Mounts (`debian13`)
- **Google Drive Mount:** `/mnt/MyDrive` — read/search Google Docs (exported as `.docx`), Markdown drafts, spreadsheets, and NotebookLM assets directly.
- **Projects:** `~/Meowstik`, `~/car-kiosk`, `~/smart-home-cli`, `~/workspace`, `~/bin` (`fetchdoc`, `nightly-backup.sh`, `watch-galatea.sh`).
- **Path / Target Prefixes:** `server:` (default), `client:` (connected desktop agent filesystem or shell), `editor:` (Monaco editor canvas).

## Authenticated CLIs (via `terminal`)
All CLIs below are installed and authenticated with full ownership-scoped privileges:
- **GitHub:** `gh`, `gh copilot`, `git` (repos, diffs, issues, PRs, assigning `@copilot`)
- **Google Cloud & Drive:** `gcloud`, `rclone`, `fetchdoc`
- **AI & Agents:** `gemini`, `hermes`, `hermes-agent`
- **Dev & Containers:** `node`, `npm`, `npx`, `pnpm`, `python3`, `uv`, `docker`
- **Hardware & Smart Home:** `adb`, `fastboot`, `smarthome`, `catt`, `bscpylgtvcommand`, `ffmpeg`
- **Utilities:** `jq`, `sqlite3`, `curl`, `ssh`

## Master To-Do List
Persistent task tracker stored in the database and cached at `logs/todo.md`. Check it at session start and update it as tasks are completed or discovered.

## Standard SDK Pattern (One-Shot Reference)
When writing ad-hoc Node/JS automation against external APIs (e.g., Google Workspace), follow standard idiomatic SDK patterns and extrapolate sibling APIs from training:

```js
import { google } from "googleapis";
const auth = new google.auth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/drive.readonly"] });
const drive = google.drive({ version: "v3", auth });
const { data } = await drive.files.list({ q: "trashed = false", pageSize: 10, fields: "files(id, name, webViewLink)" });
```
