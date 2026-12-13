import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PromptComposer } from "../server/services/prompt-composer";

vi.mock("../server/storage", () => ({ storage: {} }));
vi.mock("../server/integrations/tavily", () => ({ tavilySearch: vi.fn() }));
vi.mock("../server/services/family-recognition", () => ({ getFamilyContext: () => "" }));

describe("Meowstik idea capture prompt", () => {
  const tools = readFileSync(resolve("prompts/tools.md"), "utf8");
  const composer = readFileSync(resolve("server/services/prompt-composer.ts"), "utf8");
  const section = tools.split("## Meowstik Project Ideas")[1];

  it("is included unbranded in the assembled system prompt", async () => {
    expect(section).toBeDefined();
    expect(composer).toContain('path.join(promptsDir, "tools.md")');
    expect(composer).toMatch(/brandedCoreDirectives,\s*brandedPersonality,\s*this\.tools,/);
    const prompt = await new PromptComposer().getSystemPrompt("Custom Agent", "Custom Agent", {
      includeMemory: false,
      includeCache: false,
      includeTodos: false,
    });
    expect(prompt).toContain(section.trim());
    expect(prompt).toContain("`jasonbender-c3x/Meowstik`");
  });

  it("directs automatic capture, deduplication, and asynchronous evaluation", () => {
    expect(section).toContain("without waiting to be asked");
    expect(section).toContain("Transcribe the idea faithfully");
    expect(section).toContain("Create an issue");
    expect(section).toContain("add a comment");
    expect(section).toContain("Avoid duplicate issues and repeated comments");
    expect(section).toContain("value, feasibility, and whether it should be implemented");
  });

  it("requires honest reporting and protects private information", () => {
    expect(section).toContain("do not claim the idea was recorded");
    expect(section).toContain("Do not publish secrets or unrelated private conversation");
    expect(section).toContain("respect a request not to post an idea");
  });
});
