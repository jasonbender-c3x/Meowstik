# GitHub.dev Integration

## Goal

Use GitHub.dev as a low-friction coding surface, with a Meowstik web extension
turning a user's intent into an orchestrated task and returning the plan and
proposed IDE changes for review.

## Current state

The existing [`vscode-extension/`](../vscode-extension/) targets the desktop
extension host: it uses the Node `ws` package and only declares a `main` entry
point. GitHub.dev runs extensions in a browser worker, so this extension is not
currently compatible with it. The server already has a VS Code WebSocket
endpoint at `/api/vscode/connect` and an orchestration endpoint at
`POST /api/orchestrator/orchestrate`, but they are not yet connected: the
orchestrator does not dispatch its plan through the VS Code bridge.

## Proposed plugin architecture

1. Publish a **VS Code Web extension** (or add a web entry point to the existing
   extension) with a `browser` entry point and browser-supported APIs. Use the
   browser's native `WebSocket` rather than Node-only modules.
2. Provide a Meowstik command or sidebar for entering an intent. Include only
   the active repository/workspace and editor context needed for that request.
3. Send the intent and context to Meowstik's orchestrator. Return its plan in
   the extension and let the user review and approve IDE changes before applying
   them through VS Code's workspace APIs.
4. Keep orchestration and credentials on the Meowstik server. The extension
   should not receive GitHub tokens or arbitrary server-side credentials.

The existing WebSocket protocol and orchestrator can be reused, but the
connection needs an authenticated handshake and a request/response path for
intent submission and approved IDE operations before this workflow is
implemented. Do not expose the current unauthenticated WebSocket endpoint as a
public service.

## Deployment and zero-configuration boundary

GitHub.dev is a browser-hosted editor, not a Meowstik server or compute
environment. The plugin needs a reachable Meowstik endpoint. A local default
such as `ws://localhost:5000` is not a generally usable GitHub.dev connection:
the editor is served over HTTPS, and a public deployment requires TLS-protected
`wss://` access and appropriate browser-origin controls.

Therefore, a truly zero-configuration first run is possible only if the
Meowstik endpoint is discoverable or provisioned for the user (for example, by
a Meowstik-hosted service or an explicit repository/environment setting).
Otherwise, the plugin must ask for the endpoint once. The endpoint must not
contain a secret. Do not put access tokens in WebSocket query parameters; use a
short-lived, authenticated connection flow.

## Delivery sequence

1. Implement and package the browser-compatible extension, with connection
   status and an intent-entry command.
2. Add authenticated server-side intent submission and connect it to the
   existing orchestrator; return the resulting plan to the plugin.
3. Add a narrow, approval-gated IDE operation protocol and tests for connection,
   intent/plan correlation, and rejected or expired credentials.
4. Validate in GitHub.dev against a TLS-enabled Meowstik endpoint before
   describing the experience as zero-config.

Until these steps are complete, the GitHub.dev integration is a design target,
not a supported capability of the existing desktop extension.

## References

- [VS Code Web Extensions](https://code.visualstudio.com/api/extension-guides/web-extensions)
- [Meowstik VS Code Integration](./VSCODE_INTEGRATION.md)
