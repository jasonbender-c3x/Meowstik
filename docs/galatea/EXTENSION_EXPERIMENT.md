# Galatea extension experiment

This document records the focused experiment that led to Galatea.

## Naming note

The project names are intentionally non-hierarchical. Do not infer a parent/child, successor, or product-tier relationship from the names. For today’s work, the only concrete deliverable is the browser extension experiment; Meowstik, Greplika, Galatea, and related names are context labels for the discussion and may overlap.

## Question

Can a browser extension provide the missing power-user layer around Gemini while delegating actual reasoning and execution to existing infrastructure instead of turning Meowstik into an ever-growing monolith?

## Answer

Yes. The extension only needs to provide:

- project and conversation navigation;
- semantic organization of the user’s Workspace Gemini chats;
- prompt libraries, chains, queues, notes, bookmarks, and shortcuts;
- a status view for jobs running on local or cloud nodes;
- approvals and handoff controls;
- a bridge to the Galatea orchestration API.

The extension should not own the model, shell, Docker daemon, cloud account, or NotebookLM implementation.

## Node model

A Galatea node is a Node.js process with a small capability protocol. It may run:

- on the user’s workstation;
- on a home server;
- in a container or VM;
- on a cloud provider with a public callback or tunnel.

Each node advertises capabilities such as `terminal`, `filesystem`, `docker`, `playwright`, `git`, `gcloud`, or a project-specific service. The orchestrator routes a job to a compatible node and streams status, logs, URLs, and artifacts back to the extension.

## Workflow model

```text
User prompt
  -> chain planner
  -> capability selection
  -> approval
  -> node job
  -> container/service
  -> port or artifact lease
  -> verification
  -> result and reusable chain
```

Existing Gemini/Copilot subscriptions, MCP servers, authenticated CLIs, and provider connectors supply most of the behavior. Galatea’s custom responsibilities are routing, state, approvals, identity, and presentation.

## Authentication and state

The intended single-user deployment uses the user’s Google OAuth identity and Drive as the durable user-owned state store. OAuth material should be stored as an encrypted bundle in a private application-data location, with short-lived node sessions and revocation support. The extension should never handle raw passwords or expose tokens to page scripts.

## First implementation slice

1. Build a Manifest V3 side panel.
2. Add a local Node.js orchestrator with a node registration endpoint.
3. Register one local node with terminal, filesystem, Git, Docker, and Playwright capabilities.
4. Run a typed prompt chain that starts a container, exposes its assigned port, and streams logs.
5. Read the user’s visible Gemini Workspace discussion threads and capture stable metadata/content references for local organization.
6. Add semantic chat organization as an overlay over the authenticated Gemini Workspace UI.
7. Add membership/entitlement lookup for hosted features, while keeping local execution available.

## Today’s scope

Build the browser-extension path for accessing Gemini Workspace discussion threads. NotebookLM should remain an optional MCP-backed integration; no NotebookLM MCP server is currently available in the active local tool configuration, so it should not block the first extension slice.

The first thread-access slice should be read-only:

1. Detect whether the active tab is a supported Gemini Workspace page.
2. Discover visible conversation/thread entries without assuming brittle fixed IDs.
3. Extract title, URL or route reference, visible timestamps/labels, and user-approved content.
4. Send normalized thread records to the extension side panel or local node.
5. Store only the organization overlay locally until explicit Drive synchronization is enabled.
