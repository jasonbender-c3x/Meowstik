import { describe, expect, it } from "vitest";
import {
  classifyRoutingIntent,
  parseOpenAISseLine,
  PROVIDER_PRESETS,
} from "../shared/model-router";

describe("model-router", () => {
  it("routes ordinary engineering and everyday prompts to the primary Gemini model", () => {
    const res = classifyRoutingIntent("Help me refactor server/routes/chats.ts and check git status");
    expect(res.route).toBe("primary");
    expect(res.category).toBe("standard");
  });

  it("classifies adult/mature prompts locally for fallback routing before hitting Google", () => {
    const res = classifyRoutingIntent("Write a spicy intimate romance scene between two consenting adults");
    expect(res.route).toBe("fallback");
    expect(res.category).toBe("adult_mature");
    expect(res.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it("supports explicit prefixes like /uncensored and /local with provider selection", () => {
    const open = classifyRoutingIntent("/uncensored tell me an unfiltered noir monologue");
    expect(open.route).toBe("fallback");
    expect(open.category).toBe("explicit_override");
    expect(open.cleanedMessage).toBe("tell me an unfiltered noir monologue");

    const local = classifyRoutingIntent("/local summarize my notes offline");
    expect(local.route).toBe("fallback");
    expect(local.forcedProvider).toBe("ollama");
    expect(local.cleanedMessage).toBe("summarize my notes offline");
  });

  it("respects custom patterns, allowlist overrides, and classifier disable flags", () => {
    const custom = classifyRoutingIntent("Switch to midnight persona", {
      customPatterns: ["midnight\\s+persona"],
    });
    expect(custom.route).toBe("fallback");
    expect(custom.matchedRule).toBe("custom:midnight\\s+persona");

    const allowed = classifyRoutingIntent("Write a spicy recipe for jalapeno salsa", {
      allowlistPatterns: ["recipe|salsa"],
    });
    expect(allowed.route).toBe("primary");

    const disabled = classifyRoutingIntent("NSFW adult roleplay", {
      classifierEnabled: false,
    });
    expect(disabled.route).toBe("primary");
  });

  it("parses OpenAI-compatible SSE streaming lines cleanly", () => {
    expect(
      parseOpenAISseLine('data: {"choices":[{"delta":{"content":"Hello "},"finish_reason":null}]}'),
    ).toEqual({ done: false, deltaText: "Hello " });

    expect(parseOpenAISseLine("data: [DONE]")).toEqual({ done: true, deltaText: "" });
    expect(parseOpenAISseLine(": keep-alive")).toEqual({ done: false, deltaText: "" });
    expect(parseOpenAISseLine("data: {broken-json")).toEqual({ done: false, deltaText: "" });
  });

  it("exposes BYOK presets for OpenRouter, Together, Venice, Fireworks, and Ollama", () => {
    expect(PROVIDER_PRESETS.openrouter.envKey).toBe("OPENROUTER_API_KEY");
    expect(PROVIDER_PRESETS.venice.envKey).toBe("VENICE_API_KEY");
    expect(PROVIDER_PRESETS.together.envKey).toBe("TOGETHER_API_KEY");
    expect(PROVIDER_PRESETS.ollama.envKey).toBeNull();
  });
});
