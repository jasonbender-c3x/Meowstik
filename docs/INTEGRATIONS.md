# Integrations

Third-party services that Meowstik connects to.

---

## Google — OAuth 2.0

**Required env vars:**
```env
GOOGLE_CLIENT_ID=your_client_id
GOOGLE_CLIENT_SECRET=your_client_secret
GOOGLE_REDIRECT_URI=http://localhost:5000/api/auth/google/callback
```

**Setup:**
1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
2. Create an OAuth 2.0 Client ID (Web Application)
3. Add your redirect URI to the authorized list
4. Enable APIs: Gmail, Calendar, Drive, Docs, Sheets, Tasks, People, Cloud Text-to-Speech

**OAuth scopes requested:**
- `email`, `profile` — basic identity
- `gmail.modify` — read + send email
- `calendar` — full calendar access
- `drive` — full Drive access
- `documents` — Docs read/write
- `spreadsheets` — Sheets read/write
- `tasks` — Tasks access
- `contacts` — Contacts read/write
- `cloud-platform` — for TTS fallback

Tokens stored in the `google_oauth_tokens` table, refreshed automatically.

### Google Docs simultaneous editing assessment

**Recommendation:** The workflow is valuable for drafting and reviewing together,
but do not ship a headless-browser collaborator now. First prototype an opt-in,
API-based editing workflow with explicit approval and conflict handling. This is
a proposal, not a feature currently implemented or validated with live users.

The existing [Docs integration](../server/integrations/google-docs.ts) can read,
create, append, and replace text; these operations are also exposed as chat
tools. Its append reads an end index and then writes without a revision guard,
and replace changes all matching text. Neither operation implements a
collaboration-aware edit loop. The text reader extracts body paragraphs, not
the complete structured document, and does not request all document tabs.

| Approach | Feasibility and trade-offs |
|----------|----------------------------|
| Separate Playwright/Puppeteer browser | A separately authenticated browser could use the Docs UI as another collaborator while the user edits, subject to Google sign-in and document permissions. However, login challenges, session/cookie protection, canvas/UI changes, focus and selection errors, and browser resource costs make unattended editing fragile. The existing native Playwright session is headed and owner-bound, with explicit user-to-AI control handoff; it is not a dedicated simultaneous Docs editor. |
| Google Docs API | Structured reads and `documents.batchUpdate` can work while a person edits in Docs without automating its UI. Google's server can merge a write against collaborator changes using `targetRevisionId`; Meowstik would not implement its own operational-transformation algorithm. This is not a keystroke stream or a guarantee that a merged edit preserves the author's intent. |

For an API-first prototype:

1. Require explicit document selection, edit permission and user approval of a
   bounded change; preserve owner/session checks and protect OAuth tokens.
   Avoid assuming the existing Google credential plumbing is user-isolated.
2. Read the current structured document and revision, including the relevant
   tab. Use `requiredRevisionId` for a conservative first version: if anything
   changed, re-read, recompute and ask for approval again rather than blindly
   retrying. Consider `targetRevisionId` only for changes whose merged result
   is acceptable; stale target revisions can also be rejected. Surface
   conflicts and verify the resulting document.
3. Use targeted edits with correct indexes and tab IDs instead of global
   replacement. Handle structured content, rate limits and authorization
   errors. For observing human edits, evaluate polling or Drive change
   notifications followed by a fresh Docs read; neither is a guaranteed
   character-by-character presence stream.
4. Test with two authorized collaborators on a disposable document: concurrent
   edits at the same and different locations, stale revisions, multiple tabs,
   formatting, denied access and retry/approval behavior. Measure latency and
   compare the result with the intended change before considering rollout.

Sources: [Google Docs collaboration and WriteControl best practices](https://developers.google.com/workspace/docs/api/how-tos/best-practices),
[batchUpdate and revision controls](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate),
and [Drive change tracking](https://developers.google.com/workspace/drive/api/guides/manage-changes).

---

## Google Cloud TTS — Chirp3-HD

**See [TTS.md](./TTS.md) for full documentation.**

**Recommended:** Service account authentication.

```env
GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}
```

Alternatively, set `GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json`.

**API used:** `textspeech.googleapis.com/v1/text:synthesize`

**Model:** `en-US-Chirp3-HD-{VoiceName}` with `NEURAL2` synthesis

---

## Google Gemini AI

**Required:**
```env
GEMINI_API_KEY=your_key_from_aistudio
```

**Models used:**
| Context | Model |
|---------|-------|
| Main chat | `gemini-2.5-pro` (or `gemini-2.0-flash` for lighter queries) |
| Evolution suggestions | `gemini-3-flash-preview` |
| Summarization Engine | `gemini-2.0-flash` |
| JIT tool prediction fallback | `gemini-3-flash-preview-lite` |

**Library:** `@google/genai` v1.x

---

## Twilio — SMS & Voice

**Required for SMS/calling:**
```env
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your_auth_token
TWILIO_PHONE_NUMBER=+15551234567
```

**Location:** `server/integrations/twilio.ts`

**Features:**
- Inbound SMS webhook — Twilio POSTs to your server, AI responds
- Outbound SMS via `sms_send` tool
- Inbound call handling with TwiML voice responses
- Outbound AI calling — AI conducts entire conversations via `call_make` tool
- Voicemail detection + transcription
- `call_conversations` and `sms_messages` tables for history

**Webhook configuration:**
- SMS webhook: `https://your-domain/api/twilio/sms`
- Voice webhook: `https://your-domain/api/twilio/voice`
- Configure these URLs in your [Twilio Console](https://console.twilio.com)

---

## GitHub

**For GitHub repository operations.** The current server has no automatic
feedback-to-PR workflow.

Set up via OAuth in the UI (sign in with GitHub), or provide a PAT:
```env
GITHUB_TOKEN=ghp_your_personal_access_token
```

**Library:** `@octokit/rest` v22

**Operations:**
- Create/update files
- Create branches
- Open pull requests
- Add PR comments (tagging `@copilot`)
- Read repos, issues, PRs

**Agent identity:** PRs are attributed to "Agentia Compiler" agent or the user's custom GitHub signature from `user_branding`.

---

## ElevenLabs TTS (Optional Fallback)

**Not the primary TTS.** Used only when `TTS_PROVIDER=elevenlabs`.

```env
ELEVENLABS_API_KEY=your_key
TTS_PROVIDER=elevenlabs
```

**Location:** `server/integrations/elevenlabs-tts.ts`

**Library:** `@elevenlabs/elevenlabs-js`

---

## Exa (Neural Web Search)

```env
EXA_API_KEY=your_key
```

**Library:** `exa-js`

Exa provides semantic / neural search. Better than keyword search for conceptual queries. Used by the `exa_search` tool.

---

## Google Custom Search

```env
GOOGLE_SEARCH_API_KEY=your_api_key
GOOGLE_SEARCH_ENGINE_ID=your_engine_id
```

Traditional keyword search via Google's Custom Search JSON API. Used by the `web_search` tool.

---

## Browserbase (Remote Headless Browser)

```env
BROWSERBASE_API_KEY=your_key
BROWSERBASE_PROJECT_ID=your_project_id
```

**Library:** `@browserbasehq/sdk`

Optional — provides cloud-hosted Chromium for browser automation when a local Puppeteer instance isn't available. Used as a fallback in `server/integrations/custom-browser.ts`.

---

## Residential Proxy (Optional)

For web scraping through residential IPs:
```env
RESIDENTIAL_PROXY_URL=http://proxy.example.com:8080
RESIDENTIAL_PROXY_USER=username
RESIDENTIAL_PROXY_PASSWORD=password
```

---

## Passport (Google OAuth Sessions)

**Library:** `passport`, `passport-google-oauth20`, `express-session`

Sessions are stored server-side. The `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` vars above drive this. No separate config needed.
