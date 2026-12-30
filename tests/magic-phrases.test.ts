import { describe, expect, it } from "vitest";
import {
  detectMagicPhraseEvents,
  stripMagicPhraseCommands,
} from "../client/src/features/chat/magicPhrases";

describe("detectMagicPhraseEvents", () => {
  it("emits a deterministic wake event for the assistant phrase", () => {
    expect(detectMagicPhraseEvents("Hey Meowstik, what is the weather?"))
      .toEqual([{ type: "wake", phrase: "hey meowstik" }]);
  });

  it("emits a send event and removes both magic phrases from the message", () => {
    expect(detectMagicPhraseEvents("Hey Meowstic, check the weather, send it."))
      .toEqual([
        { type: "wake", phrase: "hey meowstic" },
        { type: "send", phrase: "send it", message: "check the weather" },
      ]);
  });

  it("does not trigger when a send phrase is only part of a larger word", () => {
    expect(detectMagicPhraseEvents("I will resend this later")).toEqual([]);
  });

  it("supports a send phrase without a wake phrase", () => {
    expect(detectMagicPhraseEvents("What time is it? Send"))
      .toEqual([{ type: "send", phrase: "send", message: "What time is it" }]);
  });

  it("treats a period as a boundary before a send phrase", () => {
    expect(detectMagicPhraseEvents("Check the weather.Send."))
      .toEqual([{ type: "send", phrase: "send", message: "Check the weather" }]);
  });

  it("removes a wake phrase followed by a period", () => {
    expect(detectMagicPhraseEvents("Hey Meowstik. Check the weather, send it."))
      .toEqual([
        { type: "wake", phrase: "hey meowstik" },
        { type: "send", phrase: "send it", message: "Check the weather" },
      ]);
  });

  it("does not trigger when a send phrase occurs before the end", () => {
    expect(detectMagicPhraseEvents("Send it after checking the weather")).toEqual([]);
  });

  it("strips commands from the edited draft instead of replacing its text", () => {
    const events = detectMagicPhraseEvents("Hey Meowstik. Call Alice, send.");

    expect(stripMagicPhraseCommands("Hey Meowstik. Call Carol, send.", events))
      .toBe("Call Carol");
  });
});
