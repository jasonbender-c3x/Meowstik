# AI contribution instructions

These rules apply to the active repository.

## Verify before claiming

- Inspect the current source tree, routes, package files, and tests before
  describing or changing behavior.
- Never claim an implementation exists without verifying its code path and,
  where practical, a focused validation command.
- Treat `docs/archive/`, `docs/historical/`, and exploratory documents as
  historical or forward-looking unless active documentation says otherwise.

## Keep code and docs synchronized

Update the relevant active documentation with every code or configuration
change:

- `docs/ARCHITECTURE.md` for boundaries and data flow
- `docs/FEATURES.md` for user-visible behavior
- `docs/INTEGRATIONS.md` for providers, secrets, and MCP
- `docs/QUICK_START.md` for setup and validation
- `docs/ROADMAP.md` for roadmap policy and links to tracked work

Update `README.md` or `docs/README.md` when navigation changes.

## Browser and architecture rules

- Prefer the native in-process Playwright Live Mode for browser control.
- Preserve explicit user-to-AI control handoff and owner/session checks.
- Do not reintroduce the removed desktop-agent, external relay, desktop-app,
  install-page, or Agents/collaboration UI architecture.
- Keep the browser extension as a separate active integration.

## Security

- Protect OAuth tokens, API keys, service-account material, session secrets,
  cookies, and personal access tokens.
- Never commit secrets to source, documentation, fixtures, logs, or generated
  artifacts. Redact sensitive values in diagnostics.
- Preserve authentication, CSRF, ownership, and least-privilege checks.

## Validation

Run the smallest focused validation for the change. For cross-cutting changes:

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
git diff --check
```

Do not commit unless explicitly requested.

## Conventions

- Use ES module `import` and `export` syntax.
- Name test files with the `.test.tsx` suffix for React tests.
