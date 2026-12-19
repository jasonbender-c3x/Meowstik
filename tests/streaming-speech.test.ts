import { describe, expect, it } from "vitest";
import { sanitizeForSpeech } from "../client/src/features/chat/streamingSpeech";

describe("sanitizeForSpeech", () => {
  it("removes style tags and spoken stage directions", () => {
    expect(sanitizeForSpeech("[style: bright] Hello. <tone>Warm</tone> _sighs_"))
      .toBe("Hello.");
  });
});
