import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Express } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  createChat: vi.fn(),
  getChats: vi.fn(),
  getLlmInteractionStats: vi.fn(),
  addMessage: vi.fn(),
  getMessagesByChatId: vi.fn(),
  getAttachmentsByMessageId: vi.fn(),
  generateContentStream: vi.fn(),
  getJitToolDeclarations: vi.fn(),
  compose: vi.fn(),
  executeToolCall: vi.fn(),
}));

vi.mock("../server/storage", () => ({
  storage: {
    createChat: state.createChat,
    getChats: state.getChats,
    getLlmInteractionStats: state.getLlmInteractionStats,
    addMessage: state.addMessage,
    getMessagesByChatId: state.getMessagesByChatId,
    getAttachmentsByMessageId: state.getAttachmentsByMessageId,
    logLlmUsage: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("../server/services/google-genai", () => ({
  createGoogleGenAI: () => ({ models: { generateContentStream: state.generateContentStream } }),
  isVertexAIConfigured: () => false,
}));
vi.mock("../server/gemini-tools", () => ({ geminiFunctionDeclarations: [] }));
vi.mock("../server/gemini-tools-guest", () => ({ getJitToolDeclarations: state.getJitToolDeclarations }));
vi.mock("../server/services/prompt-composer", () => ({
  promptComposer: { compose: state.compose, getSystemPromptBreakdown: () => ({ components: [] }) },
}));
vi.mock("../server/services/recall-service", () => ({
  recallService: { ingestMessage: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock("../server/services/tool-dispatcher", () => ({ toolDispatcher: { executeToolCall: state.executeToolCall } }));
vi.mock("../server/services/io-logger", () => ({ ioLogger: { logInput: vi.fn(), logOutput: vi.fn(), cleanup: vi.fn() } }));
vi.mock("../server/services/llm-debug-buffer", () => ({ llmDebugBuffer: { add: vi.fn() } }));
vi.mock("../server/services/family-recognition", () => ({ recognizeFamilyMember: vi.fn() }));
vi.mock("../server/services/style-parser", () => ({
  parseVoiceStyle: vi.fn(),
  stripAllVoiceTags: (text: string) => text,
}));

import { registerChatRoutes } from "../server/routes/chats";
import { registerClientErrorRoute, registerDebugRoutes } from "../server/routes/debug";
import { registerUtilityRoutes } from "../server/routes/utility";
import { createWorkspaceRouter } from "../server/routes/workspace";

function routeHarness(): {
  app: Express;
  paths: string[];
  handlers: Map<string, (...args: any[]) => any>;
} {
  const paths: string[] = [];
  const handlers = new Map<string, (...args: any[]) => any>();
  const register = (method: string) => (path: string, ...callbacks: Array<(...args: any[]) => any>) => {
    paths.push(`${method} ${path}`);
    handlers.set(`${method} ${path}`, callbacks[callbacks.length - 1]);
  };

  return {
    app: {
      get: register("GET"),
      post: register("POST"),
      patch: register("PATCH"),
      put: register("PUT"),
      delete: register("DELETE"),
    } as unknown as Express,
    paths,
    handlers,
  };
}

afterEach(() => vi.clearAllMocks());

describe("chat route registration", () => {
  it("streams a tool-loop answer once and hides its next-turn block", async () => {
    state.addMessage.mockImplementation(async (message) => ({
      ...message, id: message.role === "user" ? "user-message" : "ai-message",
      createdAt: new Date().toISOString(),
    }));
    state.getMessagesByChatId.mockResolvedValue([]);
    state.getAttachmentsByMessageId.mockResolvedValue([]);
    state.getJitToolDeclarations.mockResolvedValue({ declarations: [] });
    state.compose.mockResolvedValue({ systemPrompt: "prompt", attachments: [] });
    state.executeToolCall.mockResolvedValue({ success: true, result: "ok" });
    async function* initialTurn() {
      yield { functionCalls: [{ name: "test_tool", args: {} }] };
    }
    async function* continuation() {
      yield { text: "Answer. <next_turn_" };
      yield { text: "small_talk>[style: warm] Ready.</next_turn_small_talk>" };
    }
    state.generateContentStream.mockResolvedValueOnce(initialTurn()).mockResolvedValueOnce(continuation());
    const { app, handlers } = routeHarness();
    registerChatRoutes(app);
    const writes: string[] = [];
    const res = {
      setHeader: vi.fn(), flushHeaders: vi.fn(),
      write: (data: string) => writes.push(data), end: vi.fn(),
      status: vi.fn().mockReturnThis(), json: vi.fn(),
    };

    await handlers.get("POST /api/chats/:id/messages")!({
      params: { id: "chat-1" }, body: { content: "Hello", verbosityMode: "mute" },
      authStatus: { userId: null, isAuthenticated: false, isGuest: true },
    }, res);

    const events = writes.flatMap((data) => data.split("\n"))
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    expect(events.map((event) => event.text || "").join("")).toBe("Answer. ");
    const done = events.find((event) => event.done);
    expect(done?.nextTurnSmallTalk).toEqual(["[style: warm] Ready."]);
    expect(done?.savedMessage.content).toBe("Answer.");
    expect(state.generateContentStream).toHaveBeenCalledTimes(2);
  });

  it("uses trusted auth status, not a client-supplied owner, when creating a chat", async () => {
    state.createChat.mockResolvedValue({ id: "chat-id", userId: "signed-in-user" });
    const { app, handlers } = routeHarness();
    registerChatRoutes(app);
    const req = {
      authStatus: { userId: "signed-in-user", isGuest: false },
      body: { title: "Hello", userId: "attacker", isGuest: true },
    };
    const res = { json: vi.fn(), status: vi.fn().mockReturnThis() };

    await handlers.get("POST /api/chats")!(req, res);

    expect(state.createChat).toHaveBeenCalledWith(expect.objectContaining({
      userId: "signed-in-user",
      isGuest: false,
    }));
  });

  it("keeps the non-blocking auth status middleware ahead of chat registration", () => {
    const source = readFileSync(resolve(process.cwd(), "server/routes.ts"), "utf8");
    expect(source.indexOf("app.use(checkAuthStatus)")).toBeLessThan(
      source.indexOf("registerChatRoutes(app)"),
    );
  });
});

describe("debug route registration", () => {
  it("keeps persistent and statistics endpoints ahead of the parameterized LLM route", () => {
    const { app, paths } = routeHarness();
    registerClientErrorRoute(app);
    registerDebugRoutes(app);

    const parameterized = paths.indexOf("GET /api/debug/llm/:id");
    expect(paths.indexOf("POST /api/debug/client-errors")).toBeGreaterThanOrEqual(0);
    expect(paths.indexOf("GET /api/debug/llm/persistent")).toBeLessThan(parameterized);
    expect(paths.indexOf("GET /api/debug/llm/stats")).toBeLessThan(parameterized);
    expect(paths.filter((route) => route === "DELETE /api/debug/llm/persistent/cleanup")).toHaveLength(1);
  });

  it("requires authentication before returning newly reachable LLM statistics", async () => {
    const { app, handlers } = routeHarness();
    registerDebugRoutes(app);
    const handler = handlers.get("GET /api/debug/llm/stats")!;
    const unauthenticatedResponse = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler({ authStatus: { isAuthenticated: false, userId: null } }, unauthenticatedResponse);
    expect(unauthenticatedResponse.status).toHaveBeenCalledWith(401);
    expect(state.getLlmInteractionStats).not.toHaveBeenCalled();

    const stats = { interactions: 4 };
    state.getLlmInteractionStats.mockResolvedValue(stats);
    const nonAdminResponse = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler(
      { authStatus: { isAuthenticated: true, userId: "user-1" }, user: { role: "user" } },
      nonAdminResponse,
    );
    expect(nonAdminResponse.status).toHaveBeenCalledWith(403);
    expect(state.getLlmInteractionStats).not.toHaveBeenCalled();

    const adminResponse = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler(
      { authStatus: { isAuthenticated: true, userId: "admin-1" }, user: { role: "admin" } },
      adminResponse,
    );
    expect(adminResponse.json).toHaveBeenCalledWith(stats);
  });
});

describe("workspace and utility route groups", () => {
  it("preserves Google Workspace mount order", () => {
    const router = createWorkspaceRouter();
    const mountPatterns = (router as any).stack.map((layer: any) => String(layer.regexp));
    const expected = ["/drive", "/gmail", "/calendar", "/docs", "/sheets", "/tasks"];
    const positions = expected.map((prefix) =>
      mountPatterns.findIndex((pattern: string) => pattern.includes(prefix.slice(1))),
    );

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("registers JIT, codebase, browser, and documentation routes in their original order", () => {
    const { app, paths } = routeHarness();
    registerUtilityRoutes(app);

    expect(paths).toEqual([
      "POST /api/jit/predict",
      "POST /api/jit/context",
      "GET /api/jit/examples",
      "POST /api/codebase/analyze",
      "GET /api/codebase/progress",
      "POST /api/browser/load",
      "GET /api/documentation/:path(*)",
    ]);
  });
});
