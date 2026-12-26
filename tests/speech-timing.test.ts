import { describe, expect, it } from "vitest";
import { estimateWordTimings, wordAtTime } from "../client/src/features/chat/speechTiming";

describe("speech timing", () => {
  it("allocates longer words proportionally and retains their original offsets", () => {
    const text = "Hi, wonderful world. Go!";
    const words = estimateWordTimings(text, 6);
    expect(words.map((word) => text.slice(word.start, word.end))).toEqual(["Hi", "wonderful", "world", "Go"]);
    expect(words[1].endTime - words[1].startTime).toBeGreaterThan(words[0].endTime - words[0].startTime);
    expect(wordAtTime(words, 0)).toEqual(words[0]);
    expect(wordAtTime(words, words[1].startTime)).toEqual(words[1]);
    expect(wordAtTime(words, 6)).toBeNull();
  });

  it("handles decimals, punctuation, unicode, and invalid durations", () => {
    const text = "Version 3.14 works!\nCafé isn't silent.";
    const words = estimateWordTimings(text, 4);
    expect(words.map((word) => text.slice(word.start, word.end))).toEqual([
      "Version", "3", "14", "works", "Café", "isn't", "silent",
    ]);
    expect(estimateWordTimings("... ", 4)).toEqual([]);
    expect(estimateWordTimings(text, 0)).toEqual([]);
    expect(estimateWordTimings(text, Infinity)).toEqual([]);
    expect(wordAtTime(words, -1)).toBeNull();
  });
});
