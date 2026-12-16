import { describe, expect, it } from "vitest";
import {
  extractArticleHtml,
  isPublicReadAddress,
  parseYouTubeCaptions,
  parseYouTubePlayerResponse,
  validateReadUrl,
} from "../server/services/read-to-me";
import {
  extractUrls,
  parseReadingControl,
  splitTextForSpeech,
} from "../client/src/features/chat/readToMe";

describe("Read to Me extraction helpers", () => {
  it("extracts article text without navigation, ads, or scripts", () => {
    const article = extractArticleHtml(`
      <html><head><title>Example &amp; Guide</title></head><body>
        <nav>Navigation links</nav><main><h1>Article heading</h1>
        <p>First paragraph with &amp; entities.</p><script>tracker()</script>
        <p>Second paragraph.</p><aside>Advertisement</aside></main>
      </body></html>
    `);
    expect(article.title).toBe("Example & Guide");
    expect(article.text).toContain("First paragraph with & entities.");
    expect(article.text).not.toContain("Navigation links");
    expect(article.text).not.toContain("tracker");
    expect(article.text).not.toContain("Advertisement");
    const encodedMarkup = extractArticleHtml("<article><p>&amp;lt;tag&amp;gt;</p></article>");
    expect(encodedMarkup.text).toBe("&lt;tag&gt;");
  });

  it("reads player caption tracks and decodes transcript text", () => {
    const response = parseYouTubePlayerResponse(
      'ytInitialPlayerResponse = {"videoDetails":{"title":"A video"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=abc"}]}}};',
    );
    expect(response?.videoDetails.title).toBe("A video");
    expect(parseYouTubeCaptions("<transcript><text>Hello &amp; welcome</text><text>Next line</text></transcript>"))
      .toBe("Hello & welcome Next line");
  });

  it("accepts public web URLs and rejects unsupported schemes and private IPs", () => {
    expect(validateReadUrl("https://example.com/article").hostname).toBe("example.com");
    expect(() => validateReadUrl("file:///etc/passwd")).toThrow();
    expect(() => validateReadUrl("******example.com")).toThrow();
    expect(isPublicReadAddress("8.8.8.8", 4)).toBe(true);
    expect(isPublicReadAddress("127.0.0.1", 4)).toBe(false);
    expect(isPublicReadAddress("::1", 6)).toBe(false);
    expect(isPublicReadAddress("::ffff:7f00:1", 6)).toBe(false);
    expect(isPublicReadAddress("2002:7f00:1::1", 6)).toBe(false);
  });
});

describe("Read to Me queue helpers", () => {
  it("extracts multiple links while excluding trailing punctuation", () => {
    expect(extractUrls("Read https://example.com/a. Then https://example.org/b)."))
      .toEqual(["https://example.com/a", "https://example.org/b"]);
  });

  it("recognizes speech controls and splits long narration into bounded chunks", () => {
    expect(parseReadingControl("Pause!")).toBe("pause");
    expect(parseReadingControl("Keep going")).toBe("resume");
    expect(parseReadingControl("Skip this section")).toBe("skip-section");
    expect(parseReadingControl("Summarize the rest")).toBe("summarize");
    expect(parseReadingControl("Bookmark this")).toBe("bookmark");
    expect(parseReadingControl("Tell me about this")).toBeUndefined();
    const chunks = splitTextForSpeech("First sentence. ".repeat(120), 100);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 100)).toBe(true);
  });
});
