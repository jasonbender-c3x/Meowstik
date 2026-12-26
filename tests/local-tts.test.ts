import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("requestLocalSpeech", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requests local audio and returns the WAV response", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ audioBase64: "UklGRg==", mimeType: "audio/wav" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { requestLocalSpeech } = await import("../client/src/lib/local-tts");
    const result = await requestLocalSpeech("An offline paragraph.");

    expect(fetchMock).toHaveBeenCalledWith("/api/speech/local", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "An offline paragraph." }),
      signal: undefined,
    });
    expect(result).toEqual({ audioBase64: "UklGRg==", mimeType: "audio/wav" });
  });

  it("returns null and avoids repeated requests when Piper is not configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 501 });
    vi.stubGlobal("fetch", fetchMock);

    const { requestLocalSpeech } = await import("../client/src/lib/local-tts");
    await expect(requestLocalSpeech("First paragraph.")).resolves.toBeNull();
    await expect(requestLocalSpeech("Second paragraph.")).resolves.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back when the local server cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    const { requestLocalSpeech } = await import("../client/src/lib/local-tts");
    await expect(requestLocalSpeech("Offline paragraph.")).resolves.toBeNull();
  });

  it("uses local audio when available and browser speech when it is not", async () => {
    const { playLocalFirst } = await import("../client/src/lib/local-tts");
    const playLocal = vi.fn().mockResolvedValue(true);
    const speakFallback = vi.fn().mockResolvedValue(undefined);

    await playLocalFirst({ audioBase64: "UklGRg==", mimeType: "audio/wav" }, playLocal, speakFallback);
    expect(playLocal).toHaveBeenCalledOnce();
    expect(speakFallback).not.toHaveBeenCalled();

    await playLocalFirst(null, playLocal, speakFallback);
    expect(speakFallback).toHaveBeenCalledOnce();
  });

  it("falls back when local audio cannot be played", async () => {
    const { playLocalFirst } = await import("../client/src/lib/local-tts");
    const speakFallback = vi.fn().mockResolvedValue(undefined);

    await playLocalFirst(
      { audioBase64: "invalid", mimeType: "audio/wav" },
      vi.fn().mockResolvedValue(false),
      speakFallback,
    );

    expect(speakFallback).toHaveBeenCalledOnce();
  });
});
