import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TTSProvider, useTTS } from "../client/src/contexts/tts-context";

describe("TTS playback progress", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses the audio clock and stops reporting after playback is stopped", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const source = {
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    };
    const context = {
      state: "running",
      currentTime: 10,
      destination: {},
      decodeAudioData: vi.fn(async () => ({ duration: 5 })),
      createBufferSource: () => source,
    };
    vi.stubGlobal("AudioContext", vi.fn(function () { return context; }));
    let tts!: ReturnType<typeof useTTS>;
    function Consumer() {
      tts = useTTS();
      return null;
    }
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => { root.render(<TTSProvider><Consumer /></TTSProvider>); });
    const progress = vi.fn();
    let playback!: Promise<boolean>;
    await act(async () => {
      playback = tts.playAudioBase64(btoa("audio"), "audio/mpeg", progress);
      await Promise.resolve();
    });
    expect(progress).toHaveBeenLastCalledWith(0, 5);
    context.currentTime = 11.25;
    await act(async () => { vi.advanceTimersByTime(50); });
    expect(progress).toHaveBeenLastCalledWith(1.25, 5);
    await act(async () => { tts.stopSpeaking(); });
    expect(source.stop).toHaveBeenCalledOnce();
    const calls = progress.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(200);
      source.onended?.();
      await playback;
    });
    expect(progress).toHaveBeenCalledTimes(calls);
    await act(async () => { root.unmount(); });
  });

  it("skips the active speech request but preserves the next queued item", async () => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    let tts!: ReturnType<typeof useTTS>;
    function Consumer() {
      tts = useTTS();
      return null;
    }
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => { root.render(<TTSProvider><Consumer /></TTSProvider>); });
    await act(async () => {
      tts.enqueueSpeech("First paragraph.");
      tts.enqueueSpeech("Second paragraph.");
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      tts.skipSpeaking();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => { tts.stopSpeaking(); });
    await act(async () => { root.unmount(); });
  });
});
