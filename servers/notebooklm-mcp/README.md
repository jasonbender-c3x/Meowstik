# NotebookLM MCP Server

This package exposes the repository's Playwright-based NotebookLM integration
through a stdio Model Context Protocol server.

The server uses a persistent Playwright profile and saved session cookies. It
does not accept Google passwords through MCP. The repository MCP configurations
launch this server headed so `notebooklm_manual_login` can open the Google
authentication page; direct launches remain headless unless
`NOTEBOOKLM_HEADLESS=false` is set.

## Configuration

| Variable | Default |
| --- | --- |
| `NOTEBOOKLM_HEADLESS` | `true` |
| `NOTEBOOKLM_USER_DATA_DIR` | `~/.meowstik/notebooklm-profile` |
| `NOTEBOOKLM_COOKIE_PATH` | `~/.meowstik/notebooklm-cookies.json` |

Run it from the repository root with:

```bash
pnpm --filter @meowstik/server-notebooklm dev
```

The initial tool set is intentionally small: initialize the browser, inspect
authentication, perform manual login, open a notebook, ask a question, add a
file source, and close the browser.
