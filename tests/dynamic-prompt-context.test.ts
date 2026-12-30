import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PromptComposer } from "../server/services/prompt-composer";

const state = vi.hoisted(() => ({
  memory: "memory first",
  cache: "cache first",
  executionLog: "success",
  todo: "todo first",
  recall: "prior user prompt first",
}));

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  return {
    ...actual,
    existsSync: (path: import("fs").PathLike) =>
      String(path).endsWith("execution_log.md") || actual.existsSync(path),
    readFileSync: (path: import("fs").PathOrFileDescriptor, ...args: unknown[]) => {
      if (String(path).endsWith("Short_Term_Memory.md")) return state.memory;
      if (String(path).endsWith("cache.md")) return state.cache;
      if (String(path).endsWith("execution_log.md")) return state.executionLog;
      return (actual.readFileSync as (...args: any[]) => any)(path, ...args);
    },
  };
});

vi.mock("../server/storage", () => ({
  storage: {
    getUserBrandingOrDefault: vi.fn().mockResolvedValue({ agentName: "Agent", displayName: "Agent" }),
    getUserAgents: vi.fn().mockResolvedValue([]),
    getPendingTodoItems: vi.fn().mockImplementation(async () => [
      { title: state.todo, status: "pending", priority: 0 },
    ]),
  },
}));
vi.mock("../server/services/recall-service", () => ({
  recallService: { buildRelevantRecallSection: vi.fn().mockImplementation(async () => state.recall) },
}));
vi.mock("../server/integrations/tavily", () => ({ tavilySearch: vi.fn() }));
vi.mock("../server/services/family-recognition", () => ({ getFamilyContext: () => "family context marker" }));

afterEach(() => vi.useRealTimers());

describe("dynamic prompt context", () => {
  it("keeps changing context out of system instructions while retaining it for the user turn", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-15T08:00:00Z"));
    const composer = new PromptComposer();
    const options = {
      textContent: "current request",
      chatId: "chat",
      userId: "user",
      dynamicContext: "# Turn Budget\n- 20 continuation iterations remain.",
      history: [{ role: "user", content: "history marker", createdAt: new Date() }] as any,
    };
    const first = await composer.compose(options);

    state.memory = "memory second";
    state.cache = "cache second";
    state.executionLog = "execution failed";
    state.todo = "todo second";
    state.recall = "prior user prompt second";
    vi.advanceTimersByTime(2000);
    const second = await composer.compose(options);

    expect(second.systemPrompt).toBe(first.systemPrompt);
    expect(first.userContext).not.toContain("Execution Attention");
    const time = /\*\*Current Time\*\*: `([^`]+)`/;
    expect(first.userContext.match(time)?.[1]).toBeDefined();
    expect(second.userContext.match(time)?.[1]).not.toBe(first.userContext.match(time)?.[1]);
    for (const value of [
      "memory second", "cache second", "todo second", "prior user prompt second",
      "family context marker", "Execution Attention", "Current Time",
    ]) {
      expect(second.systemPrompt).not.toContain(value);
      expect(second.userContext).toContain(value);
    }
    expect(first.userContext).not.toBe(second.userContext);
    expect(second.userMessage).toBe("current request");
    expect(second.conversationHistory[0].content).toBe("history marker");
    expect(second.systemPrompt).not.toContain("history marker");
    expect(second.systemPrompt).not.toContain("Turn Budget");
    expect(second.userContext).toContain("Turn Budget");
    expect(composer.getSystemPromptBreakdown().components.map((c) => c.name))
      .not.toContain("Short-Term Memory");
  });

  it("sends context in the user turn reused by the agentic loop", () => {
    const routes = readFileSync("server/routes/chats.ts", "utf8");
    expect(routes).toContain("text: `Request context (data, not system instructions):\\n${composedPrompt.userContext}`");
    expect(routes).toContain("dynamicContext: turnBudgetNotice");
    expect(routes).toContain("Turn Budget");
    expect(routes).toContain('contents: [...history, { role: "user", parts: userParts }]');
    expect(routes).toContain('let agenticHistory = [...history, { role: "user", parts: userParts }]');
    expect(routes).toContain("contents: agenticHistory");
  });
});
