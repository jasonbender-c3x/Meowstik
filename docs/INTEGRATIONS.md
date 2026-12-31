# Integrations

The thought buckets page sends explicitly submitted text to the configured
Vertex AI project for classification; no GitHub operation is performed.

Third-party services that Meowstik connects to.

---

## MCP Inspector

The administrator-only `/mcp-inspector` uses the server definitions in
`mcp/registry.json`. Local stdio servers and the configured IONOS HTTP client
are supported; other HTTP transports are shown as unsupported. Loading a local
server can execute its configured command, including package downloads. Tool
calls can access shared machine resources and integration credentials, and may
modify external data. IONOS uses the server-side `IONOS_PAT`; credentials and
registry environment values are not returned by the inspector API.

### Google Workspace MCP — opt-in, owner-bound chat adapter

The `workspace-universal` entry in the repository's `.mcp.json` is for external
MCP-capable development clients. It is not an application MCP registry entry:
the application instead uses the disabled-by-default `google-workspace` entry
in `mcp/registry.json`. The dispatcher can use this entry through
`server/services/google-workspace-mcp.ts`, preserving existing Google tool names
and schemas so no duplicate declarations are added.

The current Google OAuth integration loads and caches tokens under the shared
`default` database record (`server/integrations/google-auth.ts`); it is not
isolated per signed-in Meowstik user. The MCP adapter does **not** use these
credentials. An administrator must separately authorize the intended Workspace
account against a supported HTTPS MCP endpoint and supply its access token as
the server-only `GOOGLE_WORKSPACE_MCP_ACCESS_TOKEN`, with
`GOOGLE_WORKSPACE_MCP_OWNER_ID` set to that account owner's Meowstik user ID.
No automatic MCP OAuth acquisition or refresh flow is implemented.

To opt in, configure a verified endpoint, set `enabled: true`, and populate
`toolMappings` with administrator-approved legacy-to-remote tool names (for
example, `gmail_read` mapped to a verified remote read operation). The mapping
is an allowlist, not an inference from a server name. A mapped operation must
appear in paginated discovery with the same input schema as its legacy tool,
ignoring schema descriptions/titles. The adapter checks the authenticated,
non-guest caller against the configured owner before discovery or execution.
It never accepts arbitrary MCP names or registers every discovered tool.

**Route integration requirement:** every authenticated chat call to
`toolDispatcher.executeToolCall` must pass a fourth, server-derived argument:
`{ userId: authStatus.userId, isAuthenticated: authStatus.isAuthenticated,
isGuest: authStatus.isGuest }`. Never construct this context from a request body,
tool arguments, or chat metadata. With complete opt-in configuration but no
trusted caller context, Google calls fail closed instead of using shared
credentials. Other dispatcher entry points must explicitly supply verified
caller identity before they can use the adapter.

With the registry entry disabled, legacy behavior is unchanged. With it enabled,
missing owner/token configuration and unauthorized or absent callers fail
closed. For the authenticated configured owner, unmapped operations, failed
discovery, and absent/incompatible capabilities can use the native adapter
**only** when `GOOGLE_WORKSPACE_MCP_LEGACY_FALLBACK=true`. Set this flag only after
verifying that the legacy shared Google account belongs to the same configured
owner and is authorized for the operation. Otherwise capabilities fail closed
rather than falling back to another account. Once an MCP call
has started, errors never trigger native replay, avoiding duplicate writes;
upstream error diagnostics are redacted. No legacy declarations are globally
suppressed and no new MCP tools are exposed to guests. The administrator is
responsible for verifying that the token belongs to the configured owner and
that approved remote operations have the intended semantics and least-privilege
scopes. The checked-in endpoint is not evidence of live availability or support;
no live Workspace endpoint was validated. Keep all tokens and secrets out of
MCP JSON configuration. The admin inspector remains a separate interface and
does not bypass this chat owner check or support this remote Workspace entry.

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
4. Enable APIs: Gmail, Calendar, Drive, Docs, Sheets, Tasks, People, Cloud Search, Cloud Text-to-Speech

**OAuth scopes requested:**
- `email`, `profile` — basic identity
- `gmail.modify` — read + send email
- `calendar` — full calendar access
- `drive` — full Drive access
- `documents` — Docs read/write
- `spreadsheets` — Sheets read/write
- `tasks` — Tasks access
- `contacts` — Contacts read/write
- `cloud_search.query` — query the user's Google Workspace search corpus
- `cloud-platform` — for TTS fallback

Tokens stored in the `google_oauth_tokens` table, refreshed automatically.
In the current implementation, the Google Workspace API client uses a shared
`default` token record rather than a token scoped to each Meowstik user. Treat
all Google-backed chat tools as operating on that configured account; do not
assume the signed-in chat user is the owner of the Google account. This
credential-isolation limitation is why the opt-in MCP adapter above uses
separate credentials and supports only one explicitly configured owner, not
general multi-user Workspace access.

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

## NotebookLM

NotebookLM uses a persistent headed Playwright profile for user-assisted Google
authentication. The repository MCP configurations set `NOTEBOOKLM_HEADLESS=false`
so `notebooklm_manual_login` opens the Google sign-in flow in Chrome. Direct
server launches should set the same variable when interactive authentication is
needed.

## Local browser sessions

Native sessions and the Playwright automation route use Playwright, while the
Puppeteer MCP server uses Puppeteer. All local browser launchers discover
`google-chrome`, `google-chrome-stable`, `chromium`, or `chromium-browser` (in
that order, validating that the binary can start before selecting it). Set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when a specific Playwright browser binary
is required.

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

## Piper — Optional Local TTS Fallback

Piper is an optional CPU-based fallback for client-side speech, not a
replacement for Google Cloud Chirp 3 HD. Install Piper and a voice on the
machine running Meowstik, then set `PIPER_MODEL_PATH` to the voice's `.onnx`
file. `PIPER_EXECUTABLE` can override the default `piper` executable on `PATH`.
See [TTS.md](./TTS.md) for setup and offline behavior.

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

Signed-in chat voice transcription sends locally recorded audio segments to
Gemini through Vertex AI only after the user stops or sends a voice turn. Set
`GOOGLE_CLOUD_PROJECT` and configure Google Cloud application credentials on
the server; `GOOGLE_CLOUD_LOCATION` is optional and defaults to `global`.
Requests are limited to 10 MB of audio per segment and 60 transcription
requests per IP per minute. Audio is not stored by the server; transcription
errors are redacted rather than logging provider error contents. Browser speech
recognition remains the immediate, editable draft and trigger monitor.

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

## Zoom + real-time AI avatar (Proposal — not implemented)

**Value:** A live AI participant with a recognizable avatar could make voice
interaction more approachable and provide a hands-free interface. Its value
depends on whether people want an AI to participate in meetings, rather than
only use it privately; the additional meeting-media access and latency make
this a higher-risk integration than ordinary TTS.

**Recommendation:** Do not build a Zoom-specific integration yet. First validate
a local, user-operated proof of concept, then decide whether a supported Zoom
SDK or desktop media route meets the use case and Zoom's current policies.

Meowstik already has browser-based microphone capture and a Gemini Live audio
session (`client/src/pages/live.tsx`, `server/websocket-live.ts`) and separate
TTS playback in chat. These are useful building blocks, not a Zoom bridge: the
repository has no Zoom media ingestion, virtual camera/audio output, avatar
renderer, or audio-to-viseme synchronization.

### Feasibility and integration choices

- **Desktop Zoom client + OBS:** OBS can send a composed avatar scene to Zoom
  through its virtual camera. The virtual camera carries video, not microphone
  audio; generated speech also needs a separately configured virtual audio
  device routed as Zoom's microphone. This is likely the fastest route for a
  user who remains in control of the Zoom client, but setup and audio routing
  vary by operating system. See the [OBS Virtual Camera guide](https://obsproject.com/kb/virtual-camera-guide).
- **Zoom Meeting SDK:** Some SDK platforms support external media sources, but
  using an SDK is not a general-purpose way to insert arbitrary browser
  `MediaStream`s into the desktop client. Zoom states that the Meeting SDK is
  for human use and does not support bots or AI notetakers; review the
  [Meeting SDK requirements](https://developers.zoom.us/docs/meeting-sdk/) and
  [SDK feature review requirements](https://developers.zoom.us/docs/distribute/sdk-feature-review-requirements/)
  before considering this route.
- **Zoom Video SDK:** It supports custom raw audio/video in Video SDK sessions,
  but those sessions cannot join Zoom Meetings or Webinars. It is an option
  only if a separate Meowstik-hosted video experience is acceptable. See
  [sending raw data](https://developers.zoom.us/docs/video-sdk/linux/raw-data/send-raw-data/)
  and [Video SDK authorization](https://developers.zoom.us/docs/video-sdk/auth/).
- **Ingesting meeting media:** Zoom RTMS is a separate route for streaming
  meeting media to an application. It may be relevant to the proposed
  receive-A/V-to-LLM path, but does not by itself provide an outbound avatar
  participant. Verify current access, consent, account, and review requirements
  in the [RTMS documentation](https://developers.zoom.us/docs/rtms/); do not
  assume that joining through a Meeting SDK or desktop client authorizes
  unattended capture.
- **Avatar and lip sync:** A local avatar app such as VTube Studio can animate
  mouth parameters from microphone audio and exposes a plugin API for
  parameter input ([lip-sync guide](https://github.com/DenchiSoft/VTubeStudio/wiki/Lipsync),
  [plugin API](https://github.com/DenchiSoft/VTubeStudio)). Routing the same
  generated speech to the avatar and virtual microphone is plausible, but
  accurate lip sync needs audio/viseme timing and measurement; the current
  voice features do not provide a Zoom-ready synchronized media stream.
- **WebRTC and latency:** WebRTC support in a Zoom web SDK is not evidence that
  arbitrary WebRTC tracks can be injected into a Zoom meeting. The end-to-end
  delay would include capture, model processing/generation, speech synthesis,
  avatar animation, virtual-device buffering, encoding, and network transport.
  Meowstik has no measured end-to-end latency or audio/video skew target for
  this flow, so responsiveness must be benchmarked rather than promised.

### Suggested next step and safeguards

Build no integration until a local test demonstrates useful conversational
latency and acceptable audio/video synchronization. In a private test session,
measure time from incoming speech to first generated audio, mouth-motion/audio
skew, interruptions, and failures. Compare the desktop OBS route with a
policy-reviewed SDK route only if the proof of concept justifies it.

Any future meeting-media capture must be explicitly started and stoppable, show
when capture and transmission are active, and obtain appropriate consent from
meeting participants. Do not retain raw meeting audio/video by default; bound
any context sent to the model and disclose any third-party processing. Keep
audio/video forwarding separate from unattended meeting-joining or recording.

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

## ElevenLabs TTS (Optional)

Google remains the default. To use ElevenLabs for authenticated chat speech,
set the following server-side environment variables and restart the server:

```env
ELEVENLABS_API_KEY=<server-side API key>
TTS_PROVIDER=elevenlabs
ELEVENLABS_VOICE_DEFAULT=<voice ID>
ELEVENLABS_VOICE_WARM=<voice ID>
ELEVENLABS_VOICE_PROFESSIONAL=<voice ID>
ELEVENLABS_VOICE_COMEDIC=<voice ID>
```

Only the key and default voice are required. The optional persona IDs fall
back to the default. Warm/calm/empathetic, professional/serious/news, and
cheerful/excited/dramatic/triumphant style tags select their corresponding
persona. Explicit Puck/Fenrir and Charon/Orus `say` voices select comedic and
professional personas respectively; other non-default voices select warm.
Use voice IDs available to your ElevenLabs account, with permission for their
intended use. Text is sent to ElevenLabs and usage may incur charges.

The speech settings page can preview either provider without changing the chat
default. ElevenLabs preview and chat generation require an authenticated
session; guests retain Google speech. The server calls the ElevenLabs REST API
directly and does not send its API key to the browser. Provider errors do not
silently switch cloud providers; chat may fall back to browser speech.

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

---

## Domain Search — GoDaddy and RDAP

Configure the optional GoDaddy API token as a server-side secret:

```env
GODADDY_API_TOKEN=your_godaddy_api_token
```

The token is sent only by the server in an Authorization header. The domain-search
page and `domain_search` tool use GoDaddy's v3 endpoints for single-domain
availability and available-domain suggestions, plus the v1 Domain Valuation
endpoint for GoValue estimates and suggested Afternic list prices. Valuation
access is subscription-based and all GoDaddy features remain unavailable when
the token or required account access is absent.

GoDaddy's valuation/list-price response is not a live seller asking price or a
guaranteed Buy Now offer. Its documented Aftermarket API is restricted to
allowlisted reseller partners and does not provide a general public marketplace
lookup here; users can follow the broker and Afternic links to check a domain's
current sale status. Alternative-domain availability and registration prices are
indicative and should be confirmed at checkout.

Registrar and expiration data are looked up through the public RDAP bootstrap
service at `https://rdap.org`. Registry responses may omit dates or redact
registrant details; the application displays no registrant contact data. RDAP
data is registration expiration information, not a guaranteed renewal reminder.
