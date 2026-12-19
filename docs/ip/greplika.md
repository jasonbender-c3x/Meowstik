# Greplika: working IP and project record

**Status:** Open-source product concept and architecture direction  
**Primary goal:** Provide a Replit-like workflow without opaque infrastructure or AI markups.

## Product thesis

Users should be able to bring their own GitHub, Gemini, Google Cloud, domain-provider, and other service accounts. Greplika should orchestrate the tools and CLIs needed to turn a prompt into a working, tested, deployed application while the user pays providers directly.

The core software should be fully open source. Optional sponsorship-funded services may cover ongoing backend maintenance, hosted workflow execution, synchronization, monitoring, connector updates, or other real infrastructure costs. Core local execution and self-hosting should not be artificially disabled.

## Architecture direction

```text
Browser workspace
  -> workflow orchestrator
      -> Copilot SDK coding agent
      -> Gemini and other model adapters
      -> local Docker/CLI runner
      -> GitHub and Drive persistence
      -> Google Cloud connector
      -> browser automation for UI-only setup
      -> future provider connectors
```

## Initial Google-focused workflow

1. Authenticate GitHub and Google through OAuth.
2. Select or create a repository and project workspace.
3. Analyze the codebase and produce a deployment plan.
4. Generate Docker, CI, and Cloud Run configuration.
5. Show permissions, cost estimates, and intended changes.
6. Obtain approval for spending and infrastructure changes.
7. Build, deploy, observe, and return logs and rollback information.
8. Persist project artifacts and reusable workflow definitions in user-owned Drive.

Playwright may assist with intimidating onboarding where no reliable API exists. It should not silently create accounts, accept billing terms, defeat CAPTCHA, or enter credentials. The user should take over those steps and return control after authorization.

## Design principles

- User-owned accounts and direct provider billing.
- Provider-neutral connector interfaces, starting with Google.
- Deterministic CLIs and APIs underneath agent reasoning.
- Explicit approval gates for destructive, costly, or externally visible actions.
- Reproducible workflows with checkpoints, retries, rollback, and audit history.
- Local-first execution with optional hosted services.
- No raw credentials committed to repositories or stored as ordinary Drive documents.

## Relationship to Galatea and Meowstik

Meowstik provides the working template and reference implementation. Galatea is the personal distribution being built first. Greplika is the open orchestration and infrastructure layer that can run Galatea, Copilot-powered workflows, and future clients.

## Community model

The useful core is intentionally free and open source. Contributors can add connectors, workflow packs, runners, UI improvements, tests, documentation, and provider integrations. A low-cost GitHub Sponsors tier can fund hosted services that require maintenance without paywalling the core.
