# Agent Skills / Playbooks

Operational playbooks for AI agents working with Jason (the Unicreator), his
home-hub fleet, and Meowstik. These are written so any agent — Muse,
Gemini, Copilot, or Meowstik itself — reads the same rules and makes the same
judgment calls. The prompts and accumulated state are the precious IP; these
files are how that state survives across runtimes and accounts.

| Skill | Covers |
|-------|--------|
| [fleet-operations.md](./fleet-operations.md) | The touchscreen AIO fleet, LAN services, fallback access, verify-before-claiming |
| [meowstik-development.md](./meowstik-development.md) | Say tool, magic phrases, TTS rules, terminal speech policy, PR workflow |
| [safety-and-approvals.md](./safety-and-approvals.md) | Confirm-before-acting rules, mail/Drive handling, secrets, communication style |
| [morning-routines.md](./morning-routines.md) | Morning paper, briefing podcast, inbox day plan — who owns what |

Rules that apply everywhere:

- Verify a thing actually works before claiming it is connected or done.
- Never commit or repeat secrets (tokens, verification codes, credentials).
- Confirm before deleting, spending, sending, or creating cloud resources.
- Jason is the **Unicreator**, not "the user," in UI copy and address.

Keep these files current: when a fact here goes stale (a machine joins the
tailnet, a routine changes time), update the skill in the same change.
