import { describe, expect, it } from "vitest";
import {
  isSpeechSafeTerminalCommand,
  redactSensitiveTokens,
} from "../server/services/terminal-speech-policy";

describe("isSpeechSafeTerminalCommand", () => {
  it("allows plain gh commands", () => {
    expect(isSpeechSafeTerminalCommand("gh pr list")).toBe(true);
    expect(isSpeechSafeTerminalCommand("gh issue view 12")).toBe(true);
    expect(isSpeechSafeTerminalCommand("env gh repo view")).toBe(true);
    expect(isSpeechSafeTerminalCommand("gh")).toBe(true);
  });

  it("blocks credential-producing gh subcommands", () => {
    expect(isSpeechSafeTerminalCommand("gh auth token")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh auth status --show-token")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh secret list")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh api user")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh config get oauth_token")).toBe(false);
  });

  it("blocks env/secret dumps and non-gh commands", () => {
    expect(isSpeechSafeTerminalCommand("env")).toBe(false);
    expect(isSpeechSafeTerminalCommand("printenv")).toBe(false);
    expect(isSpeechSafeTerminalCommand("echo hello")).toBe(false);
    expect(isSpeechSafeTerminalCommand("GH_TOKEN=abc gh pr list")).toBe(false);
    expect(isSpeechSafeTerminalCommand("env FOO=bar gh pr list")).toBe(false);
  });

  it("blocks compound shell pipelines and chaining", () => {
    expect(isSpeechSafeTerminalCommand("gh pr list; gh auth token")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh pr list && cat ~/.config/gh/hosts.yml")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh pr list | tee /tmp/x")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh pr list $(gh auth token)")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh pr list > /tmp/x")).toBe(false);
    expect(isSpeechSafeTerminalCommand("gh pr list\ngh auth token")).toBe(false);
  });
});

describe("redactSensitiveTokens", () => {
  it("redacts GitHub tokens", () => {
    const out = redactSensitiveTokens("token is ghp_1234567890abcdefghij1234567890abcd ok");
    expect(out).not.toContain("ghp_");
    expect(out).toContain("[redacted]");
    expect(redactSensitiveTokens("github_pat_11ABCDEFG0aBcDeFgHiJkLmNoPqRsTuVwXyZ"))
      .toBe("[redacted]");
  });

  it("redacts bearer tokens and credential assignments", () => {
    expect(redactSensitiveTokens("Authorization: Bearer abcdef1234567890"))
      .toBe("Authorization: Bearer [redacted]");
    expect(redactSensitiveTokens("api_key=supersecretvalue")).toBe("api_key=[redacted]");
    expect(redactSensitiveTokens("password: hunter2")).toBe("password: [redacted]");
  });

  it("redacts credentials in URLs and long secret-looking strings", () => {
    expect(redactSensitiveTokens("https://user:pass123@example.com/repo.git"))
      .toBe("https://[redacted]@example.com/repo.git");
    expect(redactSensitiveTokens("a".repeat(48))).toBe("[redacted]");
  });

  it("leaves ordinary gh table output intact", () => {
    const table = "298\tFix voice sends\tDRAFT\n299\tAdd spoken feedback\tMERGED";
    expect(redactSensitiveTokens(table)).toBe(table);
  });
});
