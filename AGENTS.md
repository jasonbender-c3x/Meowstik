# AI contribution instructions

These rules apply to the active repository.

## Verify before claiming

- Inspect the current source tree, routes, package/workspace files, and tests
  before describing or changing behavior.
- Never claim an implementation exists without verifying the code path and,
  where practical, a focused test or validation command.
- Treat `docs/historical/`, `docs/archive/`, `docs/core/`, and exploratory
  Galatea/IP documents as historical or forward-looking unless the active docs
  explicitly say otherwise.

## Keep code and docs synchronized

After every code or configuration change, update the relevant documentation in
the same change. Use `docs/ARCHITECTURE.md` for boundaries and data flow,
`docs/FEATURES.md` for user-visible behavior, `docs/INTEGRATIONS.md` for
providers/secrets/MCP, `docs/local-development.md` for operations and
validation, and `docs/CHANGELOG.md` for verified removals/replacements.
Update README links or the documentation map when navigation changes.

## Browser and architecture rules

- Prefer the native in-process Playwright Live Mode for browser control.
- Preserve explicit user-to-AI control handoff and owner/session checks.
- Do not reintroduce the removed desktop-agent, external relay, desktop-app,
  install-page, or Agents/collaboration UI architecture.
- Keep the browser extension as a separate active integration.

## Security

- Protect OAuth tokens, API keys, service-account material, session secrets,
  cookies, and personal access tokens.
- Never commit secrets or place them in documentation, fixtures, logs, or
  generated artifacts. Redact sensitive values in diagnostics.
- Preserve authentication, CSRF, ownership, and least-privilege checks.

## Validation

Run the smallest focused validation for the change. For cross-cutting changes,
use:

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
git diff --check
```

Do not commit unless explicitly requested.

## Commands

- `pnpm run dev` — run the development task

## Code Map

- `src/` — application source
- `docs/` — project documentation
- `servers/` — packages

## Conventions

- Use ES module `import` and `export` syntax.
- Name test files with the `.test.tsx` suffix.
