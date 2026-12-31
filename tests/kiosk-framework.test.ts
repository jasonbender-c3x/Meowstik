import { describe, expect, it } from "vitest";
import {
  DEFAULT_KIOSK_CONFIG,
  extractYouTubeVideoId,
  getNextEnabledCardIndex,
  sanitizeKioskConfig,
} from "../shared/kiosk";

describe("kiosk framework utilities", () => {
  it("extracts YouTube video IDs from common URL formats and bare IDs", () => {
    expect(extractYouTubeVideoId("jfKfPfyJRdk")).toBe("jfKfPfyJRdk");
    expect(
      extractYouTubeVideoId("https://www.youtube.com/watch?v=jfKfPfyJRdk&t=30"),
    ).toBe("jfKfPfyJRdk");
    expect(extractYouTubeVideoId("https://youtu.be/xRPjKQtRXR8?si=abc")).toBe(
      "xRPjKQtRXR8",
    );
    expect(
      extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
    ).toBe("dQw4w9WgXcQ");
    expect(
      extractYouTubeVideoId("https://www.youtube.com/live/xRPjKQtRXR8"),
    ).toBe("xRPjKQtRXR8");
    expect(extractYouTubeVideoId("https://example.com/not-youtube")).toBeNull();
    expect(extractYouTubeVideoId("too-short")).toBeNull();
  });

  it("rotates cleanly across enabled cards forward and backward", () => {
    const cards = [
      { enabled: true },
      { enabled: false },
      { enabled: true },
      { enabled: false },
    ];
    expect(getNextEnabledCardIndex(cards, 0, 1)).toBe(2);
    expect(getNextEnabledCardIndex(cards, 2, 1)).toBe(0);
    expect(getNextEnabledCardIndex(cards, 0, -1)).toBe(2);
    expect(
      getNextEnabledCardIndex([{ enabled: false }, { enabled: false }], 0, 1),
    ).toBe(-1);
  });

  it("falls back to defaults on invalid config payloads", () => {
    const safe = sanitizeKioskConfig({ latitude: 999 });
    expect(safe.locationName).toBe(DEFAULT_KIOSK_CONFIG.locationName);
    expect(safe.cards.length).toBeGreaterThanOrEqual(4);
  });
});
