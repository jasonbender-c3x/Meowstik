import { describe, expect, it } from "vitest";
import { sanitizeTextForTTS } from "../shared/tts";

describe("sanitizeTextForTTS", () => {
  it("removes complete and unfinished fenced code blocks without removing surrounding prose", () => {
    expect(sanitizeTextForTTS("Before.\n```ts\nconst secret = 42;\n```\nAfter.", "normal"))
      .toBe("Before. After.");
    expect(sanitizeTextForTTS("```js\nalert('no')", "normal")).toBe("");
    expect(sanitizeTextForTTS("```js\\ncode\\n```\\nAfter.", "normal")).toBe("After.");
  });

  it("normalizes escaped newlines and strips markdown, HTML, and URLs", () => {
    expect(sanitizeTextForTTS("# Heading\\n\\n**Bold** and *italic* [link](https://example.com) `inline` <b>text</b> https://example.com", "normal"))
      .toBe("Heading. Bold and italic link inline text");
  });

  it("returns no speech in mute mode", () => {
    expect(sanitizeTextForTTS("Hello world", "mute")).toBe("");
  });

  it("speaks at most two sentences from the first non-empty paragraph in low mode", () => {
    expect(sanitizeTextForTTS("```\ncode\n```\n\nFirst sentence. Second sentence. Third sentence.\n\nLater paragraph.", "low"))
      .toBe("First sentence. Second sentence.");
    expect(sanitizeTextForTTS("First paragraph\\n\\nSecond paragraph", "low")).toBe("First paragraph");
  });

  it("caps long summaries at a sentence or word boundary", () => {
    const firstSentence = "A ".repeat(100).trim() + ".";
    expect(sanitizeTextForTTS(`${firstSentence} ${"Long ".repeat(40)}end.`, "low")).toBe(firstSentence);
    expect(sanitizeTextForTTS("word ".repeat(100), "low").length).toBeLessThanOrEqual(300);
  });

  it("keeps all prose in normal and experimental modes", () => {
    const text = "One. Two. Three.\\n\\nFour.";
    expect(sanitizeTextForTTS(text, "normal")).toBe("One. Two. Three. Four.");
    expect(sanitizeTextForTTS(text, "experimental")).toBe("One. Two. Three. Four.");
    expect(sanitizeTextForTTS(text)).toBe("One. Two. Three. Four.");
  });
});
