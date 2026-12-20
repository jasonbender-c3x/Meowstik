# Galatea

## Purpose

Galatea is a thin browser-extension orchestration layer around the Meowstik template, Gemini, Copilot, MCP servers, CLIs, and user-owned execution nodes. She is not a second monolithic intelligence layer and does not need to reproduce the template’s entire tool ecosystem.

The names in this project are working labels, not a hierarchy. The immediate deliverable is the browser extension; other names and systems provide context, reusable code, or optional integrations.

Galatea is the personal distribution of **Greplika** being built today. Greplika is the broader open-source system and ecosystem; Galatea is the opinionated personal instance, identity, node set, workflows, and membership configuration used to develop and prove it.

“Permissive” describes the environment and workflow: the user can reach real files, repositories, terminals, Python scratchpads, browsers, CLIs, containers, and cloud accounts instead of being limited to copy/paste and document exports. Actions remain visible, attributable, and governed by user permissions.

## System shape

```text
Browser extension
  -> Galatea orchestration API
      -> Meowstik template or Gemini/Copilot planning
      -> MCP servers and authenticated CLIs
      -> local or cloud Galatea nodes
          -> Docker containers, ports, files, browsers, and services
      -> user-owned Google Drive state and OAuth credential bundle
```

Galatea nodes are ordinary Node.js applications that can run on a workstation, a home server, a VM, or a cloud container. A node registers its capabilities and reachable endpoints, then receives approved jobs from the orchestrator. A tunnel such as ngrok can expose a node when a public callback or browser-accessible port is needed; the tunnel is transport, not the execution model.

The same design supports one node or many nodes. A node may expose port `5000` or any assigned application port, and a workflow can select the node that has the required filesystem, browser, Docker, GPU, network, or cloud credentials.

## Reference products: Superpower extensions

Two Chrome extensions establish the closest existing UX reference:

- [Superpower for Gemini](https://chromewebstore.google.com/detail/superpower-for-gemini-fol/ahmdidjajeicoopcdpablhecokaepofl) adds folders, a trash bin, prompt libraries, prompt chains, message queues, bulk actions, exports, notes, bookmarks, model defaults, usage counters, keyboard shortcuts, and optional Google Drive sync.
- [Superpower for NotebookLM](https://chromewebstore.google.com/detail/superpower-for-notebooklm/pghbifgajgeohldkdnlpedhcicccokla) adds notebook and source folders, trash, bulk export, prompt optimization, prompt libraries, chains, source search, notebook notes, keyboard shortcuts, and optional Drive sync.

These products are primarily **interface augmentation**: they make Google’s existing web applications more organized, automatable, and power-user friendly. Galatea should borrow the interaction patterns—folders, chains, queues, command palettes, export, notes, modular feature switches, and local-first persistence—but extend them into a real development environment with files, terminal execution, scratchpads, repositories, tests, Docker, and deployments.

The extensions advertise local-first storage and optional synchronization to the user’s private Google Drive. They are independent of Google and appear to be distributed as Chrome Web Store products rather than as the open-source core for Galatea. Galatea should implement the same user value with an inspectable open-source extension and a local execution backend.

## Gemini Workspace and NotebookLM split

Galatea should treat these as two related but different surfaces:

### Gemini Workspace chats

The browser extension should organize the user’s existing authenticated Workspace Gemini chats without replacing or duplicating Gemini’s model infrastructure. It can add semantic folders, tags, search, bookmarks, notes, prompt references, and a local index over chats that the user has authorized the extension to read.

The original chats remain authoritative. Galatea’s semantic organization is an overlay: local-first metadata plus optional Drive synchronization, with stable references back to the original conversation. This avoids destructive migration and allows the organization model to evolve independently of Google’s UI. The implementation must use supported user authorization and respect Workspace policy; it should not scrape credentials or silently export conversations.

### NotebookLM

NotebookLM interaction belongs behind an MCP capability rather than being reimplemented as a second chat client. Galatea’s workflow engine can invoke NotebookLM operations for source management, notebook queries, exports, and artifact handling, while the extension provides discovery, status, and user-facing controls when needed.

This separation keeps the browser adapter thin:

```text
Gemini Workspace page -> Galatea extension -> local index and workflow API
NotebookLM            -> NotebookLM MCP server -> workflow engine
```

## Minimal execution thesis

Many useful workflows do not require a large custom platform. Galatea can expose a small set of dependable primitives and let prompt chains compose them:

- terminal execution with bounded working directories;
- filesystem search and editing;
- Git and GitHub CLI access;
- Gemini and Copilot subscriptions or authenticated CLIs;
- Google Cloud CLI and Google Workspace/Drive tools;
- Docker for local isolation;
- Playwright for browser tasks that have no API;
- NotebookLM through MCP;
- a workflow runner that passes structured outputs between steps.

The agent should prefer existing CLIs and MCP tools over bespoke connectors. Custom code belongs at the seams: authentication, approvals, workflow state, semantic chat indexing, event logging, and the browser-to-local bridge.

## Intent of Meowstik

Meowstik attempted to replace a constrained Gemini web workflow with an execution-capable local control plane. Its core intent was to:

- turn conversation into real actions against a filesystem, repository, browser, desktop, and remote server;
- keep the user in a single interface while tools streamed progress and results;
- preserve continuity through SQLite, logs, recall, and Google Drive/Workspace integrations;
- give Gemini practical “limbs” through browser extensions, desktop agents, Playwright/Puppeteer, SSH, GitHub, and local processes;
- make the assistant capable of building, running, testing, publishing, and iterating on projects.

The existing implementation validates the product direction. It also shows why Galatea should remain thin: Meowstik can be made highly capable without forcing every new connector, CLI, node, or workflow into the Meowstik application itself.

## Galatea versus Meowstik

| Concern | Meowstik | Galatea |
|---|---|---|
| Model connection | Gemini-centered application brain | Delegates to Meowstik, Gemini, Copilot, or another approved runtime |
| Workspace | Local control plane and personal assistant | Browser control surface and project switchboard |
| Coding workflow | Broad set of tools and pages | Prompt chains dispatched to capable nodes and CLIs |
| Tooling | Tool declarations and dispatcher | MCP/CLI discovery, routing, approvals, and status |
| Persistence | SQLite, logs, recall, Google Workspace | User-owned Drive state plus local extension/node cache |
| Deployment | Local publishing and deployment features | Selects a node, starts a container, exposes a port, and reports status |
| Scope | Personal meta-agent ecosystem | Thin multi-node orchestration layer |

## Implementation plan

### Phase 1: Thin orchestration foundation

1. Define projects, nodes, capabilities, jobs, workflow runs, approvals, and endpoint leases.
2. Provide a browser extension surface with project folders, prompt library, reusable chains, queued messages, command palette, notes, bookmarks, usage/cost counters, and modular feature toggles.
3. Keep execution outside the extension through a node protocol that can launch commands, Docker containers, browsers, and tests.
4. Reuse Meowstik’s runtime, logs, Git, publishing, and deployment concepts as capabilities exposed through the protocol.
5. Add a minimal local node before adding cloud nodes.

### Phase 2: Official Gemini integration

1. Implement a Gemini adapter using the official authentication and API/process flow.
2. Normalize model messages, tool calls, streaming events, usage, and failures behind a provider-neutral interface.
3. Give the agent workspace tools first: inspect, edit, search, terminal, scratchpad, test, browser, and Git.
4. Require explicit approval for destructive filesystem actions, credential use, spending, infrastructure changes, and external publishing.

### Phase 3: Copilot and workflow orchestration

1. Add Copilot SDK as the coding-agent adapter and keep Gemini available for planning, research, and Google-native operations.
2. Represent prompt chains as typed workflows with inputs, outputs, permissions, estimated cost, checkpoints, retries, and rollback.
3. Support the core loop: prompt -> plan -> scaffold -> run -> test -> deploy -> observe -> iterate.
4. Record every workflow step in an event log that can be replayed, inspected, and exported.

### Phase 3A: Extension and power-user shell

1. Build a Manifest V3 side-panel extension for Gemini, NotebookLM, and Galatea workspace pages.
2. Keep the extension thin: detect page state, add controls, capture user-approved context, and communicate with the local Galatea backend.
3. Store preferences, folders, prompts, chains, notes, and queue state locally using browser storage.
4. Offer optional Google Drive `appDataFolder` synchronization without routing notebook, chat, or source content through a Greplika server.
5. Add adapters for Gemini and NotebookLM DOM changes behind versioned page-integration modules so UI changes do not infect the workflow engine.
6. Build a semantic chat index for the user’s Workspace Gemini conversations, preserving source conversation identifiers and never treating the overlay as the canonical chat store.

### Phase 3B: Prompt-chain workflow kit

1. Define a small typed chain format with named steps, inputs, outputs, tool requirements, approvals, and failure handling.
2. Provide chain steps for terminal, filesystem, GitHub, Gemini, Google Cloud, Drive, Docker, Playwright, and NotebookLM MCP.
3. Allow chains to pause for user takeover during authentication, billing, CAPTCHA, destructive actions, or ambiguous decisions.
4. Persist chain definitions and run history in the project workspace, with optional Drive backup.
5. Start with practical chains: analyze repository, scaffold app, run tests, repair failure, containerize, deploy Cloud Run, and summarize/document the result.

### Phase 4: User-owned services and nodes

1. Authenticate GitHub and Google through OAuth with least-privilege scopes.
2. Use the user’s Google Drive for project documents, artifacts, membership state, and an encrypted OAuth credential bundle; nodes decrypt only the credentials needed for an approved job.
3. Add Google Cloud connectors for projects, Artifact Registry, Cloud Build, Cloud Run, Cloud Storage, logging, and budgets.
4. Add Docker as the local execution boundary and a provider interface for future cloud connectors.

### Phase 5: Assisted onboarding

Use Playwright where a provider lacks a suitable API, especially for guided onboarding and setup. The user should take over for account creation, billing, identity verification, CAPTCHA, and credential entry. After OAuth or API access is granted, Galatea can automate the deterministic configuration steps.

## MVP acceptance test

Given a GitHub repository and an authenticated Google account, Galatea should be able to:

1. inspect and explain the repository;
2. generate a Dockerfile and deployment plan;
3. show required permissions and estimated cloud costs;
4. receive approval;
5. build and deploy to Cloud Run;
6. provision or select Drive-backed project storage;
7. return the URL, logs, revision, rollback path, and reusable workflow definition.

## Membership and enterprise path

Galatea can begin as a single-user application. A membership flag can gate hosted features that have real maintenance and server costs without changing the open-source local node or core workflow format.

The flag is an entitlement switch, not the security boundary. Enterprise readiness requires workspace isolation, node registration, scoped OAuth, audit events, revocation, secure tunnel authentication, and predictable data retention. Those controls can be added without changing the thin-extension architecture.

## Relationship to Greplika

Galatea is the personal user-facing extension and agent experience. Greplika is the open-source orchestration and infrastructure ecosystem around that experience. Galatea is the first working Greplika distribution, while Greplika connectors and workflows remain reusable by other local, browser, and future hosted clients.
