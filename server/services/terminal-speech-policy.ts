/**
 * Speech-safety policy for spoken terminal output.
 *
 * Only plain, single `gh` commands may have their output broadcast for
 * text-to-speech, and even then the output is redacted first. Anything that
 * could print credentials — `gh auth token` and friends, env/secret dumps,
 * compound shell pipelines that smuggle a second command past the check —
 * is never spoken. The terminal itself still shows the real output; this
 * policy only governs what gets read aloud.
 */

// Shell metacharacters that chain, pipe, substitute, or redirect commands.
// Their presence anywhere means the spoken output would not be just the
// output of one plain `gh` invocation, so fail closed.
const COMPOUND_SHELL = /[;|&`<>\n\r]|\$\(|\|\||&&/;

// `gh` subcommands whose output can contain or reveal credentials, or that
// can fetch arbitrary credentialed API responses.
const BLOCKED_GH_SUBCOMMANDS = new Set([
  "auth",
  "secret",
  "variable",
  "config",
  "api",
]);

// Words that indicate a credential-producing invocation regardless of shape.
const CREDENTIAL_WORDS = /\b(token|secret|password|passwd|credential|private[-_]?key|api[-_]?key)\b/i;

/**
 * True only when `command` is a single plain `gh ...` invocation (optionally
 * prefixed by a bare `env`) whose output is safe to speak after redaction.
 */
export function isSpeechSafeTerminalCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed || COMPOUND_SHELL.test(trimmed)) return false;
  if (CREDENTIAL_WORDS.test(trimmed)) return false;

  const tokens = trimmed.split(/\s+/);
  let index = 0;
  if (tokens[index] === "env") {
    // Bare `env gh ...` only: assignments (FOO=bar) or env flags could carry
    // or expose credentials, so anything else after `env` fails closed.
    index += 1;
    if (tokens[index] !== "gh") return false;
  }
  // Environment assignments (GH_TOKEN=... gh ...) are never spoken.
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[index] ?? "")) return false;
  if (tokens[index] !== "gh") return false;

  const subcommand = tokens[index + 1];
  if (subcommand && BLOCKED_GH_SUBCOMMANDS.has(subcommand.toLowerCase())) {
    return false;
  }
  // e.g. `gh auth status --show-token` is already blocked via `auth`, but
  // keep an explicit guard for token-printing flags on any subcommand.
  if (tokens.some((token) => token.toLowerCase().includes("show-token"))) {
    return false;
  }
  return true;
}

const REDACTIONS: Array<[RegExp, string]> = [
  // GitHub tokens: classic (ghp_/gho_/ghu_/ghs_/ghr_) and fine-grained PATs.
  [/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[redacted]"],
  // Authorization bearer tokens.
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]"],
  // Common provider key shapes.
  [/\b(?:AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, "[redacted]"],
  // JWTs.
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, "[redacted]"],
  // key=value / key: value credential assignments.
  [
    /\b(token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key)(\s*[:=]\s*)\S+/gi,
    "$1$2[redacted]",
  ],
  // Credentials embedded in URLs: https://user:pass@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[redacted]@"],
  // Any remaining long secret-looking token (40+ chars of token alphabet).
  // This also redacts bare git SHAs in spoken output, which is acceptable:
  // a SHA read aloud is noise, a leaked token is not.
  [/\b[A-Za-z0-9_\-]{40,}\b/g, "[redacted]"],
];

/** Redact sensitive tokens from text before it is broadcast for speech. */
export function redactSensitiveTokens(text: string): string {
  let redacted = text;
  for (const [pattern, replacement] of REDACTIONS) {
    redacted = redacted.replace(pattern, replacement);
  }
  return redacted;
}
