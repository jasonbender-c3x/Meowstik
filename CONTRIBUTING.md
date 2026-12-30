# Contributing

## Before changing code

1. Read `AGENTS.md` and the relevant pages in `docs/`.
2. Confirm the behavior in the current source and tests.
3. Keep changes focused; do not include unrelated worktree edits.

## Local development

```bash
pnpm install
pnpm run dev
```

Use `docs/QUICK_START.md` for environment setup and integration credentials.

## Validation

Run the smallest checks covering the change. For cross-cutting changes, run:

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
git diff --check
```

Add focused tests for behavior introduced or fixed. React tests use the
`.test.tsx` suffix.

## Security and review

Never commit credentials, tokens, cookies, service-account material, or
generated secrets. Preserve authentication, CSRF, ownership, and
least-privilege checks. Update active documentation when behavior or
configuration changes.

Pull requests should state the user-visible change, validation performed, and
any known limitations or follow-up work.
