# Local development

## Requirements and startup

- Node.js 20+
- pnpm
- Chromium for native Live Mode
- Provider credentials only for the integrations under test

```bash
cd /home/runner/Meowstik
pnpm install
pnpm run dev
```

The development server is normally `http://localhost:5000`. `server/load-env.ts`
loads `.env` and managed overrides. Do not copy real secrets into examples or
commit `.env`, session files, database files, or credentials.

The root `pnpm-workspace.yaml` declares optional package globs for
`browser-extension`, `vscode-extension`, `local-agent`, `servers/*`, and
`workspace/*`. In the current checkout, `browser-extension`,
`vscode-extension`, and the packages under `servers/` exist; the `local-agent`
and `workspace/` directories do not. Do not recreate deleted packages merely
because a historical workspace glob remains.

## Validation

Use the smallest relevant check, then run broader checks when the change
crosses boundaries:

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
git diff --check
```

Extension-only changes can additionally use:

```bash
pnpm exec tsc -p tsconfig.extension.json --noEmit
```

Focused tests are in `tests/` and `src/App.test.tsx`; run a named Vitest file
with `pnpm exec vitest run tests/native-browser-session.test.ts`.

## Documentation map and workflow

1. Verify the implementation in the active tree before writing claims.
2. Update the relevant page in the same change:
   - architecture/protocols → `docs/ARCHITECTURE.md`
   - user-visible behavior → `docs/FEATURES.md`
   - providers/secrets/MCP → `docs/INTEGRATIONS.md`
   - setup/scripts/validation → this file
   - removals and replacements → `docs/CHANGELOG.md`
   - AI workflow rules → root `AGENTS.md`
3. Update `README.md` or `docs/README.md` when navigation changes.
4. Search active docs for deleted paths, stale commands, and broken relative
   links. Historical pages must be labeled historical and must not be used as
   current setup instructions.
5. Run focused validation and `git diff --check`.

## Important active paths

| Purpose | Path |
|---|---|
| Server entrypoint | `server/index.ts` |
| API route registration | `server/routes.ts`, `server/routes/index.ts` |
| React router | `client/src/App.tsx` |
| Native browser | `server/services/native-browser-session.ts` |
| Live transport | `server/websocket-live.ts` |
| Prompt composer | `server/services/prompt-composer.ts` |
| JIT declarations | `server/services/jit-tool-protocol.ts` |
| Tool dispatch | `server/services/tool-dispatcher.ts` |
| MCP registry/client | `mcp/registry.json`, `server/services/mcp-client.ts` |
| Auth | `server/googleAuth.ts`, `server/integrations/google-auth.ts` |

## Common operations

```bash
pnpm run db:push
pnpm run db:studio
python3 scripts/generate-icons.py
pnpm exec tsx scripts/<script-name>.ts
```

Use the `/runtime`, `/environment`, `/logs`, `/git`, `/publishing`, and
`/deployments` pages for tracked local projects. There is no active Install
page, desktop-app launcher, relay command, or external desktop-agent command.
## Shared documentation sync

The shared document source of truth defaults to `gdrive:!SYNC`. Install or
verify `rclone`, then run:

```bash
scripts/setup-sync.sh
scripts/sync-docs.sh
scripts/sync-docs.sh --apply
```

The first command is non-destructive. The sync command is also a dry run until
`--apply` is supplied; applied runs snapshot both sides under
`!SYNC/.history/` before invoking `rclone bisync`. Set
`MEOWSTIK_SYNC_REMOTE` to use a different configured rclone remote.
