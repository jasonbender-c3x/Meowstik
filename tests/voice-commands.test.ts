import { describe, expect, it } from "vitest";
import { classifyVoiceCommand, hasVoiceWakePhrase } from "../client/src/features/chat/voiceCommands";

describe("classifyVoiceCommand", () => {
  it.each([
    ["Stop speaking.", "stop"],
    ["Hey Meowstik, pause", "pause"],
    ["continue", "resume"],
    ["next paragraph", "skip"],
    ["go back", "back"],
    ["summarize that", "summarize"],
    ["explain in more detail", "explain"],
  ] as const)("classifies %s", (transcript, command) => {
    expect(classifyVoiceCommand(transcript)).toBe(command);
  });

  it("ignores ordinary speech that merely mentions a command", () => {
    expect(classifyVoiceCommand("I will stop by the store after this")).toBeNull();
    expect(classifyVoiceCommand("Can you summarize the report later?")).toBeNull();
  });

  it("recognizes the wake phrase required for commands that submit follow-up prompts", () => {
    expect(hasVoiceWakePhrase("Hey Meowstik, summarize")).toBe(true);
    expect(hasVoiceWakePhrase("summarize")).toBe(false);
  });
});
