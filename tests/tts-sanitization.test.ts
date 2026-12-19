import { describe, expect, it } from "vitest";
import { sanitizeTextForTTS, splitTextForTTS } from "../shared/tts";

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

  it("strips style tags and spoken stage directions", () => {
    expect(sanitizeTextForTTS("[style: cheerful, upbeat] Hello. [emotion: calm] World.", "normal"))
      .toBe("Hello. World.");
    expect(sanitizeTextForTTS("<tone>Warm</tone> **Hello** _sighs_ there.", "normal"))
      .toBe("Hello there.");
  });

  it("returns no speech in mute mode", () => {
    expect(sanitizeTextForTTS("Hello world", "mute")).toBe("");
  });

  it("omits thinking sections before selecting the first paragraph", () => {
    expect(sanitizeTextForTTS("<thinking>private notes</thinking>\n\nThe answer.", "low")).toBe("The answer.");
    expect(sanitizeTextForTTS("Before <thinking>unfinished", "normal")).toBe("Before");
  });

  it("does not speak structured JSON while allowing leading Markdown links", () => {
    expect(sanitizeTextForTTS('{"internal": "details"}', "normal")).toBe("");
    expect(sanitizeTextForTTS("[Read more](https://example.com)", "normal")).toBe("Read more");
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

  it("preserves decimal points and version numbers in low mode", () => {
    expect(sanitizeTextForTTS("The price is $3.50. Version 1.2 works. More.", "low"))
      .toBe("The price is $3.50. Version 1.2 works.");
  });

  it("keeps all prose in normal and experimental modes", () => {
    const text = "One. Two. Three.\\n\\nFour.";
    expect(sanitizeTextForTTS(text, "normal")).toBe("One. Two. Three. Four.");
    expect(sanitizeTextForTTS(text, "experimental")).toBe("One. Two. Three. Four.");
    expect(sanitizeTextForTTS(text)).toBe("One. Two. Three. Four.");
  });

  describe("splitTextForTTS", () => {
    it("splits long text into UTF-8 bounded chunks without dropping words", () => {
      const text = `${"Hello ".repeat(1000)}${"猫".repeat(2000)}`.trim();
      const chunks = splitTextForTTS(text);
      expect(chunks.length).toBeGreaterThan(1);
      expect(chunks.every((chunk) => new TextEncoder().encode(chunk).length <= 4500)).toBe(true);
      expect(chunks.join(" ").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
    });
  });
});
