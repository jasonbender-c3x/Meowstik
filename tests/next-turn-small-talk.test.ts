import { describe, expect, it } from "vitest";
import { SmallTalkFilter, parseSmallTalk, stripSmallTalk } from "../shared/next-turn-small-talk";
import { sanitizeTextForTTS } from "../shared/tts";
import { StreamingSentenceSplitter, sanitizeForSpeech } from "../client/src/features/chat/streamingSpeech";
import { SmallTalkCache } from "../client/src/features/chat/smallTalkCache";

const block = "<next_turn_small_talk>\n[style: warm] Let's keep going.\n[style: calm] I'm here.\n</next_turn_small_talk>";

describe("next-turn small talk", () => {
  it("extracts only short lines with recognized styles", () => {
    expect(parseSmallTalk("[style: warm] Hello.\n[style: unknown] Nope.\nNo tag\n[style: calm] Ready."))
      .toEqual(["[style: warm] Hello.", "[style: calm] Ready."]);
    expect(parseSmallTalk(`[style: warm] ${"x".repeat(201)}`)).toEqual([]);
  });

  it("removes complete and unfinished blocks from display and TTS", () => {
    const text = `Answer. ${block} More.`;
    expect(stripSmallTalk(text)).toBe("Answer.  More.");
    expect(stripSmallTalk("Answer. <next_turn_small_talk>secret")).toBe("Answer. ");
    expect(sanitizeTextForTTS(text)).toBe("Answer. More.");
    expect(sanitizeForSpeech(text)).toBe("Answer.  More.");
  });

  it("filters arbitrary chunk boundaries without delaying visible text", () => {
    const text = `Answer. ${block} More.`;
    for (let split = 0; split <= text.length; split++) {
      const filter = new SmallTalkFilter();
      const visible = filter.push(text.slice(0, split)) + filter.push(text.slice(split)) + filter.flush();
      expect(visible).toBe("Answer.  More.");
      expect(filter.lines).toEqual(["[style: warm] Let's keep going.", "[style: calm] I'm here."]);
    }
    const splitter = new StreamingSentenceSplitter();
    const spoken = [...splitter.push("Answer. <next_turn_"), ...splitter.push("small_talk>[style: warm] Hidden. </next_turn_small_talk> More."), ...splitter.flush()];
    expect(spoken).toEqual(["Answer.", "More."]);
    const unicode = new SmallTalkFilter();
    expect(unicode.push(`İ${block} After.`) + unicode.flush()).toBe("İ After.");
    expect(unicode.lines).toHaveLength(2);
  });

  it("isolates chats, consumes once, and discards stale or empty entries", () => {
    const cache = new SmallTalkCache();
    cache.set("a", ["[style: warm] Ready."], 100);
    cache.set("b", ["[style: calm] Hello."], 100);
    expect(cache.consume("a", 101)).toBe("[style: warm] Ready.");
    expect(cache.consume("a", 102)).toBeUndefined();
    expect(cache.consume("b", 300101)).toBeUndefined();
    cache.set("a", [], 200);
    expect(cache.consume("a", 201)).toBeUndefined();
  });
});
