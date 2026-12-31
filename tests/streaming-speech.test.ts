import { describe, expect, it } from "vitest";
import { sanitizeForSpeech, ThinkingTextFilter } from "../client/src/features/chat/streamingSpeech";

describe("sanitizeForSpeech", () => {
  it("removes style tags and spoken stage directions", () => {
    expect(sanitizeForSpeech("[style: bright] Hello. <tone>Warm</tone> _sighs_"))
      .toBe("Hello.");
  });

  describe("ThinkingTextFilter", () => {
    it("excludes thinking blocks across every chunk boundary while preserving answers", () => {
      const input = "Before <thinking>Private thought</thinking> After.";
      for (let split = 0; split <= input.length; split++) {
        const filter = new ThinkingTextFilter();
        expect(filter.push(input.slice(0, split)) + filter.push(input.slice(split)) + filter.flush())
          .toBe("Before  After.");
      }
      const unicode = new ThinkingTextFilter();
      expect(unicode.push("İ<thinking>Hidden</thinking> Answer") + unicode.flush())
        .toBe("İ Answer");
    });
  });

  it("does not join fragments into a new tag when removing voice markup", () => {
    expect(sanitizeForSpeech("<st<tone>ignored</tone>yle>text"))
      .toBe("<st yle>text");
  });
});
