import { describe, expect, it } from "vitest";
import { parseVoiceStyle, stripAllVoiceTags } from "../server/services/style-parser";
import { sanitizeTextForTTS, splitTextForTTS } from "../shared/tts";
import { VoiceStyle } from "../shared/voice-styles";

/**
 * Voice-chain redesign tests.
 *
 * The contract under test: the [style: ...] tag is parsed EXACTLY ONCE, at
 * the top of the TTS path, by parseVoiceStyle(). The resulting ParsedSpeech
 * { style, cleanText } carries the style as a value from then on.
 * sanitizeTextForTTS() only ever receives the already-parsed cleanText —
 * it never sees a live style tag, and no downstream stage re-parses one.
 */
describe("parse once: parseVoiceStyle", () => {
  it("extracts a leading [style: ...] tag and returns the style with clean text", () => {
    const result = parseVoiceStyle("[style: cheerful] I fixed the bug!");
    expect(result.style).toBe(VoiceStyle.Cheerful);
    expect(result.cleanText).toBe("I fixed the bug!");
  });

  it("returns Neutral and untouched text when there is no tag", () => {
    const result = parseVoiceStyle("Hello world");
    expect(result.style).toBe(VoiceStyle.Neutral);
    expect(result.cleanText).toBe("Hello world");
  });

  it("accepts the emotion: prefix form", () => {
    const result = parseVoiceStyle("cheerfully: I fixed the bug!");
    expect(result.style).toBe(VoiceStyle.Cheerful);
    expect(result.cleanText).toBe("I fixed the bug!");
  });

  it("falls back to Neutral for an unknown style name", () => {
    const result = parseVoiceStyle("[style: nonexistent] Hello");
    expect(result.style).toBe(VoiceStyle.Neutral);
  });

  it("strips every tag for display, separately from the voice chain", () => {
    expect(stripAllVoiceTags("[style: warm] Hello [style: calm] there")).toBe(
      "Hello there"
    );
  });
});

describe("sanitizeTextForTTS operates on already-parsed clean text", () => {
  it("keeps the style carried separately — the sanitizer never drops it", () => {
    // The whole redesigned pipeline in miniature: parse once, sanitize the
    // clean text, and the style is still there at the end.
    const speech = parseVoiceStyle("[style: warm] Hello there, friend.");
    const spoken = sanitizeTextForTTS(speech.cleanText, "normal");
    expect(speech.style).toBe(VoiceStyle.Warm);
    expect(spoken).toBe("Hello there, friend.");
    expect(spoken).not.toContain("[style:");
  });

  it("strips a leftover mid-text tag without touching the carried style", () => {
    const speech = parseVoiceStyle("[style: cheerful] First part. [style: calm] Second part.");
    const spoken = sanitizeTextForTTS(speech.cleanText, "normal");
    expect(speech.style).toBe(VoiceStyle.Cheerful);
    expect(spoken).not.toContain("[style:");
    expect(spoken).toContain("First part.");
    expect(spoken).toContain("Second part.");
  });

  it("removes fenced code, thinking blocks, HTML and markdown from speech", () => {
    const spoken = sanitizeTextForTTS(
      "# Heading\n\n**Bold** and *italic* [link](https://example.com) `inline` <b>text</b> https://example.com",
      "normal"
    );
    expect(spoken).toBe("Heading. Bold and italic link inline text");
  });

  it("removes code fences entirely", () => {
    const spoken = sanitizeTextForTTS(
      "Before.\n```ts\nconst secret = 42;\n```\nAfter.",
      "normal"
    );
    expect(spoken).not.toContain("secret");
    expect(spoken).toContain("Before.");
    expect(spoken).toContain("After.");
  });

  it("returns nothing in mute mode", () => {
    expect(sanitizeTextForTTS("Hello world", "mute")).toBe("");
  });

  it("summarizes to the first two sentences in low mode", () => {
    const spoken = sanitizeTextForTTS(
      "First sentence. Second sentence. Third sentence.\n\nLater paragraph.",
      "low"
    );
    expect(spoken).toBe("First sentence. Second sentence.");
  });

  it("caps low-mode summaries at 300 characters", () => {
    const spoken = sanitizeTextForTTS("word ".repeat(100), "low");
    expect(spoken.length).toBeLessThanOrEqual(300);
  });

  it("returns empty text for JSON-shaped input", () => {
    expect(sanitizeTextForTTS('{"internal": "details"}', "normal")).toBe("");
  });
});

describe("splitTextForTTS", () => {
  it("splits long text into UTF-8-bounded chunks that rejoin cleanly", () => {
    const text = "word ".repeat(200).trim();
    const chunks = splitTextForTTS(text, 100);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(100);
    }
    expect(chunks.join(" ")).toBe(text);
  });

  it("returns the whole text as one chunk when it fits", () => {
    expect(splitTextForTTS("Hello world")).toEqual(["Hello world"]);
  });

  it("keeps every row of unpunctuated multiline output (gh table regression)", () => {
    const table = [
      "ID  TITLE  STATE",
      "298  Fix voice sends  DRAFT",
      "299  Add spoken feedback  MERGED",
    ].join("\n");
    const spoken = splitTextForTTS(table).join(" ");
    expect(spoken).toContain("ID TITLE STATE");
    expect(spoken).toContain("298 Fix voice sends DRAFT");
    expect(spoken).toContain("299 Add spoken feedback MERGED");
  });

  it("prefers sentence-sized chunks for short responses", () => {
    expect(splitTextForTTS("First sentence. Second sentence! Third sentence?")).toEqual([
      "First sentence.",
      "Second sentence!",
      "Third sentence?",
    ]);
  });
});
