# Galatea: working IP and intent record

**Status:** Concept and implementation direction  
**Origin:** Personal distribution of Greplika, built from the Meowstik template  
**Repository context:** Meowstik  

## Core concept

Galatea is a thin, user-controlled browser-extension and Node.js orchestration layer that supplies the capabilities missing from the constrained Gemini web workflow by routing work to existing model runtimes, MCP servers, CLIs, and local or cloud execution nodes.

The objective is not to remove provider safeguards. It is to remove arbitrary interface limitations while making actions, permissions, costs, and side effects visible to the user. Galatea does not need to become a second Meowstik-sized intelligence layer.

## Problem addressed

The original workflow required copying and pasting code, imposed practical limits on large code blocks, provided no terminal or scratchpad, and reduced export to document-oriented formats. That prevented an agent from behaving like a development environment: inspect a project, edit multiple files, run code, test, debug, and deploy.

## Meowstik lineage

Meowstik is the working template and reference implementation for Greplika. Its documented architecture and current code include:

- a Gemini-centered tool loop with streaming responses;
- a React/Vite interface and Express server;
- local runtime, logs, Git, publishing, deployment, and environment pages;
- browser-extension and desktop-agent protocols;
- Playwright/Puppeteer-style browser automation;
- SSH, GitHub, Google Drive, Docs, Sheets, Gmail, Calendar, and Cloud integrations;
- SQLite-backed memory, recall, usage, and tool-call history;
- local project control-plane behavior.

Galatea should retain the successful user intent while simplifying the boundaries and making the workspace and workflow model first-class.

## Intended differentiators

1. **Thin orchestration:** route work instead of reimplementing every model, tool, or provider.
2. **Development-environment affordances:** files, terminal, scratchpad, browser, tests, and Git are reachable through nodes and CLIs.
3. **Official model access:** Gemini is connected through its supported authentication and API/process path.
4. **User control:** the user owns the repositories, Google account, cloud projects, Drive storage, and provider credentials.
5. **Observable execution:** tool calls, approvals, costs, logs, and outputs are visible and replayable.
6. **Composable operations:** prompt chains become typed workflows that can run locally or against authorized cloud providers.

## Evidence versus future claims

The Meowstik repository is evidence of prior implementation work and design intent. This record does not assert that any feature is legally novel, patentable, or exclusively owned. A legal review is required before making patent, trademark, or ownership claims.

## Terminology

- **Meowstik:** the original personal meta-agent and Gemini control-plane implementation.
- **Galatea:** the personal thin browser-extension and Node.js orchestration layer that routes official Gemini, Copilot, MCP, CLI, and node capabilities.
- **Greplika:** the broader open-source orchestration and infrastructure ecosystem that can host Galatea and other clients.
