import { describe, expect, it, vi } from "vitest";
import { buildGeminiHistory, resolveContextTurns } from "../server/routes/chat-context";
import {
  collectGeminiTurn,
  createMessagePersistenceStage,
  createToolCalls,
} from "../server/routes/chat-pipeline";
import { SmallTalkFilter } from "../shared/next-turn-small-talk";

describe("chat context pipeline", () => {
  it("bounds requested context turns and falls back for invalid values", () => {
    expect(resolveContextTurns(undefined)).toBe(50);
    expect(resolveContextTurns("bad")).toBe(50);
    expect(resolveContextTurns(2)).toBe(10);
    expect(resolveContextTurns(450)).toBe(200);
    expect(resolveContextTurns(24.8)).toBe(24);
  });

  it("omits the current message, truncates older history, and preserves noTruncate tool output", () => {
    const oldContent = "o".repeat(2100);
    const largeToolContent = "t".repeat(5100);
    const result = buildGeminiHistory([
      { id: "old", role: "user", content: oldContent, metadata: null },
      { id: "current", role: "user", content: "current", metadata: null },
      {
        id: "latest-ai",
        role: "ai",
        content: "answer",
        metadata: {
          toolResults: [
            { type: "file_get", success: true, result: { noTruncate: true, content: largeToolContent } },
            { type: "failed", success: false, result: "excluded" },
          ],
        },
      },
    ], "current");

    expect(result.previousMessages.map((message) => message.id)).toEqual(["old", "latest-ai"]);
    expect(result.history[0]).toEqual({
      role: "user",
      parts: [{ text: `${"o".repeat(2000)}\n...[truncated for context]` }],
    });
    expect(result.history[1].role).toBe("model");
    expect(result.history[1].parts[0].text).toContain(largeToolContent);
    expect(result.history[1].parts[0].text).not.toContain("excluded");
  });
});

describe("chat streaming and persistence stages", () => {
  it("filters split next-turn blocks from streamed and persisted text", async () => {
    async function* chunks() {
      yield { text: "Hello <next_turn_" };
      yield { text: "small_talk>[style: warm] Ready.</next_turn_small_talk> again" };
    }
    const filter = new SmallTalkFilter();
    const onText = vi.fn();

    const result = await collectGeminiTurn(chunks(), onText, filter);

    expect(result.fullResponse).toContain("<next_turn_small_talk>");
    expect(result.cleanContentForStorage).toBe("Hello  again");
    expect(onText.mock.calls.map(([text]) => text).join("")).toBe("Hello  again");
    expect(filter.lines).toEqual(["[style: warm] Ready."]);
  });

  it("streams text and thought strings, ignores non-string thought flags, and collects tool calls and usage", async () => {
    async function* chunks() {
      yield {
        text: "Hello",
        functionCalls: [{ name: "say", args: { utterance: "hello" } }],
        usageMetadata: { promptTokenCount: 2 },
      };
      yield {
        candidates: [{ content: { parts: [{ thought: "thinking" }, { thought: true }] } }],
        text: " world",
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 },
      };
    }
    const onText = vi.fn();

    const result = await collectGeminiTurn(chunks(), onText);

    expect(result.fullResponse).toBe("Hello<thinking>thinking</thinking>\n\n world");
    expect(result.cleanContentForStorage).toBe(result.fullResponse);
    expect(result.functionCalls).toEqual([{ name: "say", args: { utterance: "hello" } }]);
    expect(result.usageMetadata).toEqual({
      promptTokenCount: 3,
      candidatesTokenCount: 4,
      totalTokenCount: 7,
    });
    expect(onText.mock.calls.map(([text]) => text)).toEqual([
      "Hello",
      "<thinking>thinking</thinking>\n\n",
      " world",
    ]);
  });

  it("persists before starting recall ingestion and returns the saved message", async () => {
    const saved = { id: "saved-message" };
    const addMessage = vi.fn().mockResolvedValue(saved);
    const ingestMessage = vi.fn().mockResolvedValue(undefined);
    const persistMessage = createMessagePersistenceStage({ addMessage, ingestMessage });
    const input = { chatId: "chat", role: "user", content: "hello" };

    await expect(persistMessage(input, "owner")).resolves.toBe(saved);

    expect(addMessage).toHaveBeenCalledWith(input);
    expect(ingestMessage).toHaveBeenCalledWith({
      userId: "owner",
      chatId: "chat",
      messageId: "saved-message",
      role: "user",
      content: "hello",
    });
  });

  it("converts streamed function calls into dispatcher tool calls", () => {
    expect(createToolCalls([
      { name: "gmail_read", args: { messageId: "m1" } },
      { args: {} },
    ], (index) => `call-${index}`)).toEqual([
      {
        id: "call-0",
        type: "gmail_read",
        operation: "gmail_read",
        parameters: { messageId: "m1" },
        priority: 0,
      },
      {
        id: "call-1",
        type: undefined,
        operation: "execute",
        parameters: {},
        priority: 0,
      },
    ]);
  });
});
