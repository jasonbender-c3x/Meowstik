import { describe, expect, it } from "vitest";
import { sanitizeForSpeech } from "../client/src/features/chat/streamingSpeech";

describe("sanitizeForSpeech", () => {
  it("removes style tags and spoken stage directions", () => {
    expect(sanitizeForSpeech("[style: bright] Hello. <tone>Warm</tone> _sighs_"))
      .toBe("Hello.");
  });

  it("does not join fragments into a new tag when removing voice markup", () => {
    expect(sanitizeForSpeech("<st<tone>ignored</tone>yle>text"))
      .toBe("<st yle>text");
  });
});
