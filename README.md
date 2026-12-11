# Meowstik: The Meta-Agent Platform

**Universal Control Plane for AI-Human Collaboration**

Meowstik is not just a chat application. It is a comprehensive ecosystem of interconnected agents, interfaces, and protocols designed to give AI models (specifically Gemini) agency over the digital world. It bridges the gap between text-based reasoning and active execution across local desktops, web browsers, and remote servers, while also acting as a **local project control plane** for Git, runtime processes, secrets, logs, publishing, deployments, read-to-me workflows, and recall.

## Galatea and Greplika

Meowstik is a working template and reference implementation for **Greplika**. **Galatea is the personal distribution being built today**, using the same practical goal of a user-controlled Gemini workspace with the affordances of VS Code rather than a constrained chat surface. Galatea keeps the official Gemini integration while providing real files, terminal and scratchpad execution, browser and repository access, persistent project state, and explicit tool permissions.

**Greplika** is the broader open-source control-plane direction that grows from this work. **Galatea is the personal version being built today.** It uses Copilot SDK orchestration, Gemini and other model adapters, GitHub, user-owned Google Cloud and Drive resources, Docker runners, provider connectors, and reusable prompt-driven workflows to reproduce the useful parts of a Replit-style experience without hiding infrastructure costs behind a platform markup.

See:

- [Galatea intent and implementation plan](./docs/galatea/README.md)
- [Galatea IP record](./docs/ip/galatea.md)
- [Greplika IP and project record](./docs/ip/greplika.md)

---

## 🌌 The "Meta" Architecture

Meowstik operates as a hub-and-spoke model where the **Server** acts as the central brain, coordinating various "limbs" (agents) that interact with different environments.

```mermaid
graph TD
    User[User] <--> Client[Web Client / UI]
    Client <--> Server[Meowstik Server (Hub)]
    
    subgraph "The Brain (Server)"
        Server --> Gemini[Google Gemini AI]
        Server --> DB[(SQLite Database)]
        Server --> Summarizer[Summarization Engine]
    end
    
    subgraph "The Limbs (Agents)"
        Server <-->|WebSockets| Desktop[Desktop Agent]
        Server <-->|WebSockets| Extension[Browser Extension]
        Server <-->|SSH| Remote[SSH Gateway (Project Chimera)]
        Server <-->|HTTP| CloudBrowser[Browserless / Cloud Scraper]
    end

    Desktop -->|Control| LocalOS(Local OS / Screen / Keyboard)
    Extension -->|Control| UserBrowser(User's Active Tabs)
    Remote -->|Control| RemoteServer(Linux Servers)
    CloudBrowser -->|Scrape| DeepWeb(The Web)
```

---

## 📂 System Manifest (Directory Map)

Meowstik is a monorepo containing several distinct applications that work in concert:

### 1. The Core (Brain & Face)
*   **`server/`**: The neural hub. Use Express + Drizzle ORM.
    *   **Orchestrator**: Manages tool calls (`rag-dispatcher.ts`).
    *   **Protocols**: Handles real-time WebSockets for all agents.
    *   **Intelligence**: Integrates Google Gemini (`gemini-tools.ts`).
*   **`client/`**: The visual interface.
    *   A React/Vite application for chatting with the agent, visualizing agent actions, and managing configurations.

### 2. The Agents (Limbs)
These are independent applications that connect to the Server to receive instructions and stream back data (video/audio/text).

*   **`desktop-agent/`** *(Node.js)*:
    *   **Role**: Full OS control.
    *   **Capabilities**: Screen recording, mouse/keyboard injection (`@nut-tree-fork/nut-js`), global keyboard shortcuts.
    *   **Use Case**: "Watch me fix this bug in VS Code" or "Click that button for me."
*   **`browser-extension/`** *(Chrome Extension)*:
    *   **Role**: Context-aware browser companion.
    *   **Capabilities**: Reading active tabs, manipulating DOM, side-panel chat.
    *   **Use Case**: "Summarize this article" or "Fill out this form."
*   **`vscode-extension/`** *(VS Code Extension)*:
    *   **Role**: Integrated coding assistant.
    *   **Capabilities**: Bidirectional file syncing, terminal execution, voice coding.
    *   **Use Case**: "Write a new component" or "Debug this error."
*   **`local-agent/`** *(Playwright)*:
    *   **Role**: Headless background worker.
    *   **Capabilities**: Navigating web pages invisibly to perform tasks without interrupting the user.
*   **`desktop-app/`** *(Electron)*:
    *   **Role**: A native wrapper for the Client, bridging the gap between web UI and local desktop features.

### 3. Capabilities & Projects
*   **Project Chimera** (`CHIMERA_PHASE1_COMPLETE.md`): 
    *   **SSH Gateway**: Enables the AI to SSH into remote servers, run shell commands, and manage infrastructure directly from chat.
*   **Browserless Integration** (`BROWSERLESS_README.md`):
    *   **Self-Hosted Scraping**: A cost-saving architecture to run high-volume web scraping tasks using a local or cloud-hosted headless browser fleet, avoiding expensive SaaS fees.
*   **Call Recording & Voice**:
    *   Integration with Twilio for handling voice calls and SMS (`TWILIO_IMPLEMENTATION_SUMMARY.md`), allowing the AI to act as a receptionist or phone operator.

---

## 🚀 How It Works Together

1.  **User Intent**: You say, *"Log into my server and fix the Nginx config, then verify it by opening the site."*
2.  **Dispatch**: The `Server` analyzes this intent.
    *   It calls **Project Chimera** tools to SSH into the box and edit the config.
    *   It keeps the `Client` updated via SSE (Server-Sent Events).
    *   It instructs the **Browserless** module (or `local-agent`) to visit the URL and take a screenshot of the result.
3.  **Feedback**: The `Server` synthesizes the SSH output and the screenshot, and Gemini explains the result to you in the `Client`.

---

## ⚡ Quick Start (The "Universal" Way)

Since there are many moving parts, the standard dev loop focuses on the Core:

1.  **Install Dependencies**:
    ```bash
    pnpm install
    ```

2.  **Start the Brain (Server & Client)**:
    ```bash
    pnpm run dev
    ```

3.  **Connect an Limb (Optional)**:
    *   *Desktop Agent*: `cd desktop-agent && npm start`
    *   *Extension*: Load `browser-extension/` directory as an unpacked extension in Chrome.

4.  **Validate local changes before pushing**:
    ```bash
    pnpm test && pnpm build
    ```

---

## 🛠️ Local Project Control Plane

Meowstik now includes a local-machine workflow for managing app projects without leaving the main UI:

*   **`/runtime`** - define, start, stop, and inspect managed local services
*   **`/environment`** - manage owner-visible server/runtime variables and restart warnings
*   **`/logs`** - inspect runtime output, file tails, app buffers, and saved LLM IO captures
*   **`/git`** - track local repositories, inspect diffs, switch branches, and push/pull safely
*   **`/publishing`** - build and launch tracked repos, with a starter website scaffold under `projects/`
*   **`/deployments`** - review local release history and safely rollback or re-activate prior launches
*   **Recall layer** - store recent messages, summaries, and text attachments into SQLite-backed recall so prompts can include a bounded **Relevant Recall** section

---

## 📚 Documentation Index

*   **Backend Architecture**: [BACKEND_IMPLEMENTATION_SUMMARY.md](BACKEND_IMPLEMENTATION_SUMMARY.md)
*   **Browserless System**: [BROWSERLESS_README.md](BROWSERLESS_README.md)
*   **SSH / Operating System**: [CHIMERA_PHASE1_COMPLETE.md](CHIMERA_PHASE1_COMPLETE.md)
*   **Desktop Hardware**: [HARDWARE_IMPLEMENTATION_SUMMARY.md](HARDWARE_IMPLEMENTATION_SUMMARY.md)
*   **Desktop App & Computer Use**: [docs/DESKTOP_APP.md](docs/DESKTOP_APP.md)
*   **GitHub Copilot MCP Setup**: [docs/copilot/GITHUB_MCP_SETUP.md](docs/copilot/GITHUB_MCP_SETUP.md)
*   **Local Development**: [docs/local-development.md](docs/local-development.md)
*   **Feature Inventory**: [docs/FEATURES.md](docs/FEATURES.md)
*   **Search Architecture**: [docs/SEARCH_API.md](docs/SEARCH_API.md) (Gemini Grounding)
*   **VS Code Integration**: [docs/VSCODE_INTEGRATION.md](docs/VSCODE_INTEGRATION.md)

---

## 🧠 Self-Replication (NotebookLM)

Meowstik includes a powerful pipeline to "read itself" and generate a complete knowledge base for AI training. This allows you to create a "Baby Meowstik" instance in Google NotebookLM that understands the entire project history, code, and documentation.

See [NotebookLM Ingestion Guide](docs/NOTEBOOKLM_INGESTION.md) for details.

```bash
# Generate comprehensive context files for LLM ingestion
npx tsx scripts/prepare-notebooklm.ts
npx tsx scripts/prepare-notebooklm-extras.ts
```

The generated files land in `notebooklm-ingest/`. Large NotebookLM bundles are automatically split into numbered `-01`, `-02`, ... parts so each uploaded source stays within the 2 MB limit.
