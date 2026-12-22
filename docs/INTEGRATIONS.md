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
