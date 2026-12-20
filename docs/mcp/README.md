# Shared MCP server library

`mcp/registry.json` is the canonical catalog of MCP servers maintained with
Meowstik. It describes stable server IDs, capabilities, package names, launch
commands, and safe default environment values.

Clients should consume this catalog rather than duplicate server definitions:

- **Meowstik** starts a server by registry ID through its MCP client.
- **VS Code** uses equivalent entries in `.vscode/mcp.json`.
- **Gemini CLI, Copilot, and Antigravity** can use generated or manually
  translated entries for their own MCP configuration formats.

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
