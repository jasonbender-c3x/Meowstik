import { describe, it, expect } from "vitest";
import { StreamingSentenceSplitter } from "@/features/chat/streamingSpeech";

function run(mode: any, chunks: string[]) {
  const s = new StreamingSentenceSplitter(mode);
  const out: string[] = [];
  for (const c of chunks) out.push(...s.push(c));
  out.push(...s.flush());
  return out;
}

describe("StreamingSentenceSplitter", () => {
  it("splits sentences across token boundaries", () => {
    expect(run("normal", ["Hel", "lo there", ". How a", "re you? Fine", "!"])).toEqual([
      "Hello there.",
      "How are you?",
      "Fine!",
    ]);
  });

  it("does not split decimals", () => {
    expect(run("normal", ["Pi is 3.14 ok. Done"])).toEqual(["Pi is 3.14 ok.", "Done"]);
  });

  it("skips fenced code blocks, even split across chunks", () => {
    expect(
      run("normal", ["Here. ``", "`js\nconst a = 1. b!\n`", "``\nAfter code. End"])
    ).toEqual(["Here.", "After code.", "End"]);
  });

  it("flushes text before a fence", () => {
    expect(run("normal", ["Look:\n```py\nx=1\n```"])).toEqual(["Look:"]);
  });

  it("emits nothing in mute mode", () => {
    expect(run("mute", ["One. Two. Three."])).toEqual([]);
  });

  it("stops after two sentences in low mode", () => {
    expect(run("low", ["One. Two. Three. Four."])).toEqual(["One.", "Two."]);
  });

  it("stops after first paragraph in low mode", () => {
    expect(run("low", ["One.\n\nTwo. Three."])).toEqual(["One."]);
  });

  it("flushes trailing fragment on done", () => {
    const s = new StreamingSentenceSplitter("normal");
    expect(s.push("Hello world")).toEqual([]);
    expect(s.flush()).toEqual(["Hello world"]);
  });

  it("preserves per-sentence and mid-sentence [style: ...] tags as atomic chunks", () => {
    expect(
      run("normal", [
        "[style: empathetic] That bug was rough. [style: whisper] Wait for it ",
        "[style: excited] we fixed it!",
      ])
    ).toEqual([
      "[style: empathetic] That bug was rough.",
      "[style: whisper] Wait for it",
      "[style: excited] we fixed it!",
    ]);
  });
});
