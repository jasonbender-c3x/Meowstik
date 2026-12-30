---
name: meowstik-development
description: Develop Meowstik — say tool, magic phrases, TTS rules, terminal speech policy, and PR workflow.
---

# Meowstik Development

Also read the repo-root `AGENTS.md` (verify before claiming, docs sync,
validation commands). This skill adds product decisions that are easy to
accidentally undo.

## Voice architecture

- The **`say` tool is core**: HD voice output. Defined in `shared/schema.ts`
  (`SAY`), dispatched in `server/services/tool-dispatcher.ts`
  (`executeSay`), with TTS generation and chat display handled in
  `server/routes.ts`. Do not remove or bypass it.
- **Magic phrases** (`client/src/features/chat/magicPhrases.ts`): wake =
  "hey meowstik"; send = transcript *ending* with "send it"/"send" (preceded
  by space/punctuation), phrase stripped from the message. "Send it downtown"
  must not fire; "okay, send it" must.
- **No fallback audio generation** (Jason, 2026-12-28). If HD TTS fails, show
  text only. Do not reintroduce HTML Audio or browser-TTS fallback paths;
  browser speech is allowed only when explicitly selected as the TTS mode.
  Route speech through the shared `tts-context` queue; cancel in-flight TTS
  on stop (AbortController + generation guard) so stopped speech never plays
  late.
- The extension's fake "hands-free" bar is still present in this checkout.
  Its removal is pending (PR #301): Jason clicks the microphone himself.
  Do not add wake-word UI that is not actually listening.

## Terminal speech safety

Required policy (pending implementation in PR #301): only plain, single `gh`
commands may have their output spoken. Credential-producing subcommands
(`gh auth token`, secret/env dumps), environment assignments, and compound
pipelines (`;`, `&&`, `|`, `$(...)`, redirects) must be excluded from speech,
and sensitive tokens must be redacted before broadcast.

The current terminal routes match commands beginning with `gh` or `env gh`
without those restrictions, and speech broadcast does not redact tokens.
Do not rely on these safeguards being enforced or expose sensitive output to
terminal speech.
`splitTextForTTS` must preserve multiline output (e.g. `gh` table rows) —
regression-test any change to chunking.

## Identity and copy

Jason is the **Unicreator**, not "the user." UI copy, avatar labels, and
address should reflect that (crown badge, not a generic user emoji).

## Workflow

- If the main checkout has uncommitted work, use a **separate git worktree**
  from `origin/main` on a fresh branch; never stash or commit over Jason's
  in-progress changes.
- Before opening a PR: `pnpm test`, `pnpm exec tsc --noEmit`,
  `pnpm run lint`, `git diff --check`. Report pre-existing failures
  distinctly from ones you caused.
- Keep docs synchronized per `AGENTS.md` (FEATURES/ARCHITECTURE/INTEGRATIONS/
  QUICK_START as applicable) in the same change.
- Do not merge your own PR unless Jason asks.
