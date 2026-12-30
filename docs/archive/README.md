# Meowstik documentation

These pages describe the implementation in the active source tree. If a page
under `docs/historical/`, `docs/archive/`, or `docs/core/` disagrees with
these pages, treat the older page as historical.

## Documentation map

| Area | Update this page when... |
|---|---|
| Architecture | server/client boundaries, protocols, data flow, or ownership changes |
| Features | a user-visible capability is added, removed, or changes status |
| Integrations | credentials, providers, external APIs, or MCP wiring changes |
| Operations | local setup, scripts, environment variables, validation, or deployment changes |
| Migration history | a meaningful removal, replacement, or verified historical milestone is found |
| AI contribution rules | agent workflow, safety, validation, or documentation policy changes |

## Active guides

- [Galatea public landing page](./index.md)
- [Galatea exhibits](./exhibits/)
- [Public document hub](./library/)
- [Architecture](./ARCHITECTURE.md)
- [Features](./FEATURES.md)
- [Integrations](./INTEGRATIONS.md)
- [Local development and contributor workflow](./local-development.md)
- [Verified change history](./CHANGELOG.md)
- [Tools](./TOOLS.md)
- [Native Live Mode and extension](./AGENTS.md)
- [MCP registry](./mcp/README.md)
- [Prompt source](../prompts/README.md)

The old desktop-app/desktop-agent/relay and Install/Agents UI designs are
removed. Their historical descriptions remain only where explicitly labeled
as historical; active pages must not direct contributors to those paths.

## Shared documents

The repository includes a tracked `!SYNC/` layout for the local mirror of the
Google Drive source-of-truth folder. Run `scripts/setup-sync.sh` to prepare
the layout and `scripts/sync-docs.sh` to preview or apply a protected
bidirectional sync. Applied syncs create timestamped snapshots in
`!SYNC/.history/` before changing either side.
