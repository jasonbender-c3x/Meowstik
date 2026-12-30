import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const speech = vi.hoisted(() => ({
  isSpeaking: false,
  stopSpeaking: vi.fn(),
  unlockAudio: vi.fn(async () => {}),
  playAudioBase64: vi.fn(),
}));
vi.mock("@/contexts/tts-context", () => ({ useTTS: () => speech }));

import ReadToMePage from "../client/src/pages/read-to-me";

describe("Read to Me highlighting", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    speech.isSpeaking = false;
  });

  it("highlights narration as audio progresses and clears it when playback ends", async () => {
    let progress!: (time: number, duration: number) => void;
    let finish!: (played: boolean) => void;
    speech.playAudioBase64.mockImplementation((_audio, _mime, callback) => {
      progress = callback;
      return new Promise<boolean>((resolve) => { finish = resolve; });
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        url: "https://example.com", title: "Example", text: "", excerpt: "",
        wordCount: 2, summary: "Hello world.", keyPoints: [],
        narrationText: "Hello wonderful world.", estimatedMinutes: 1,
      }) })
      .mockResolvedValue({ ok: true, json: async () => ({ audioBase64: "audio", mimeType: "audio/mpeg" }) }));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("React", React);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(<ReadToMePage />); });
    const input = container.querySelector<HTMLInputElement>('[data-testid="input-read-to-me-url"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-read-to-me-summarize"]')!.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-read-to-me-audio"]')!.click();
    });
    await act(async () => { progress(0, 5); });
    expect(container.querySelector("mark")?.textContent).toBe("Hello");
    await act(async () => { progress(2, 5); });
    expect(container.querySelector("mark")?.textContent).toBe("wonderful");
    expect(container.querySelector('[data-testid="text-read-to-me-narration"]')?.textContent).toBe("Hello wonderful world.");
    await act(async () => { finish(true); });
    expect(container.querySelector("mark")).toBeNull();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-read-to-me-audio"]')!.click();
    });
    await act(async () => { progress(0, 5); });
    expect(container.querySelector("mark")?.textContent).toBe("Hello");
    speech.isSpeaking = true;
    await act(async () => { root.render(<ReadToMePage />); });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-read-to-me-audio"]')!.click();
      progress(2, 5);
    });
    expect(speech.stopSpeaking).toHaveBeenCalled();
    expect(container.querySelector("mark")).toBeNull();
    await act(async () => { finish(true); });
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  });
});
