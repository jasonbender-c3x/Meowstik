# Meowstik

Meowstik is a Node/Express and React workspace for a user-controlled Gemini
assistant. The server owns chat, tools, authentication, persistence, browser
automation, integrations, and local project controls; the React client is the
authenticated UI.

## Start here

- [Documentation index](docs/README.md)
- [Contribution guidance](CONTRIBUTING.md)
- [Agent instructions](AGENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap policy](docs/ROADMAP.md)

## Current architecture

```text
React/Vite client
        │ REST + SSE + WebSocket
        ▼
Express/Node server ── Gemini ── SQLite/Drizzle
        ├── native headed Playwright browser (Live Mode)
        ├── browser extension WebSocket
        ├── Google Workspace, GitHub, Twilio, TTS, search, MCP
        └── local runtime, environment, logs, Git, publishing, deployments
```

Live Mode launches an owner-bound headed Playwright browser in the server
process. The browser starts in `user` control mode; the user must explicitly
hand control to Gemini. There is no external desktop agent, relay service,
desktop app, or `npx meowstik-agent` setup in the current implementation.

## Quick start

Requirements: Node.js 20+, pnpm, a Chromium executable or Playwright-managed
Chromium, and credentials for the integrations you plan to use.

---

## ⚡ Quick Start (The "Universal" Way)

Since there are many moving parts, the standard dev loop focuses on the Core:

1.  **Install Dependencies**:
    ```bash
    npm install
    ```

2.  **Start the Brain (Server & Client)**:
    ```bash
    npm run dev
    ```

3.  **Connect an Limb (Optional)**:
    *   *Desktop Agent*: `cd desktop-agent && npm start`
    *   *Extension*: Load `browser-extension/` directory as an unpacked extension in Chrome.

Chat voice input records audio until the microphone button is pressed again, then sends it to the server for Gemini transcription with speaker diarization. Multi-speaker recordings are inserted with anonymous, consistent labels such as `Speaker 1` and `Speaker 2`; the service does not identify real people. Set `GEMINI_API_KEY` on the server and allow microphone access in a browser that supports `MediaRecorder`. Audio is sent to Google for processing; transcription errors are shown in the chat interface.

---


## 📚 Documentation Index

*   **Documentation Index**: [docs/README.md](docs/README.md)
*   **Architecture**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
*   **Desktop Hardware**: [docs/hp_mood_lighting.md](docs/hp_mood_lighting.md)
*   **Desktop App & Computer Use**: [docs/DESKTOP_APP.md](docs/DESKTOP_APP.md)
*   **GitHub Copilot MCP Setup**: [docs/copilot/GITHUB_MCP_SETUP.md](docs/copilot/GITHUB_MCP_SETUP.md)
*   **Search Architecture**: [docs/SEARCH_API.md](docs/SEARCH_API.md) (Gemini Grounding)
*   **VS Code Integration**: [docs/VSCODE_INTEGRATION.md](docs/VSCODE_INTEGRATION.md)

---

## 🧠 Self-Replication (NotebookLM)
```bash
pnpm install
pnpm run dev
```

The server defaults to `http://localhost:5000`. Configure secrets in `.env`
or through the managed environment UI; never commit credentials.

Focused validation:

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
git diff --check
```

## Main capabilities

- Streaming Gemini chat over SSE with multimodal attachments and tool calls.
- Prompt Composer with modular directives, personality, tool guidance, current
  time, attachments, and bounded relevant recall.
- Just-in-time tool declarations selected from the request category.
- Native Playwright Live Mode with streamed browser frames and explicit
  user/AI handoff.
- Chrome/Chromium extension for active-tab DOM actions, capture, analysis,
  side-panel chat, and voice control.
- Google Workspace, GitHub, Twilio, TTS, image/music generation, search, SSH,
  hardware, and NotebookLM/MCP integrations.

Historical and exploratory material remains under `docs/archive/` and
`docs/historical/`; it is not an instruction to use deleted runtime paths.
