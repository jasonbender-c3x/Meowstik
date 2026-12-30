# Shared MCP server library

`mcp/registry.json` is the canonical catalog of MCP servers maintained with
Meowstik. It describes stable server IDs, capabilities, package names, launch
commands, and safe default environment values.

Clients should consume this catalog rather than duplicate server definitions:

- **Meowstik** starts a server by registry ID through its MCP client.
- **VS Code** uses equivalent entries in `.vscode/mcp.json`.
- **Copilot CLI** loads the repository-root `.mcp.json`, which contains entries
  translated from every server in this registry.
- **Gemini CLI and Antigravity** can use generated or manually translated
  entries for their own MCP configuration formats.

The registry is deliberately transport-focused. Authentication secrets and
user-specific paths do not belong in it; provide those through each host's
secret/configuration mechanism.

## Adding a server

1. Add the server package under `servers/`.
2. Add a stable entry to `mcp/registry.json`.
3. Add a host adapter or generated config entry for clients that support it.
4. Document required authentication, permissions, and whether the server is
   local, remote, or hosted.

The registry is a catalog, not a requirement that every client run every
server. Each host can select the subset it needs.

## Copilot CLI

The repository-root `.mcp.json` wires all registry entries into Copilot CLI:

- Local servers use `type: "local"` with their registry command and arguments.
- Hosted servers use `type: "http"` with their registry URL.
- Registry environment defaults are copied, but credentials and user-specific
  authentication remain outside the repository.
- The workspace also overrides the user-level Git and MarkItDown entries:
  Git is confined to this repository, and MarkItDown uses the known-compatible
  Pydantic constraint.

Copilot CLI reads `.mcp.json` automatically when started from this repository.
Use `copilot mcp list` to inspect the configured servers.
