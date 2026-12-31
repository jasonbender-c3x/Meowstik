import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("../client/src/lib/queryClient", () => ({ apiRequest }));
import { useVoice } from "../client/src/hooks/use-voice";

let voice: ReturnType<typeof useVoice>;
let recorder: FakeRecorder;
const stopTrack = vi.fn();

class FakeRecorder {
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  onerror?: () => void;
  constructor() { recorder = this; }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

function Harness() {
  voice = useVoice();
  return null;
}

describe("chat voice input", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }) },
    });
    stopTrack.mockReset();
    apiRequest.mockReset();
    container = document.createElement("div");
    root = createRoot(container);
    await act(async () => root.render(<Harness />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it("records and inserts the cloud transcript after stopping", async () => {
    apiRequest.mockResolvedValue({ json: async () => ({
      transcript: "Hello there. Hi!",
      speakerSegments: [
        { speakerId: "Speaker 1", text: "Hello there." },
        { speakerId: "Speaker 2", text: "Hi!" },
      ],
      source: "gemini",
    }) });
    await act(async () => { voice.startListening(); });
    expect(voice.isListening).toBe(true);
    await act(async () => {
      voice.stopListening();
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(apiRequest).toHaveBeenCalledWith("POST", "/api/speech/transcribe", {
      audioBase64: "YXVkaW8=", mimeType: "audio/webm", language: "en-US",
    });
    expect(voice.transcript).toBe("Speaker 1: Hello there.\nSpeaker 2: Hi!");
    expect(voice.isListening).toBe(false);
    expect(stopTrack).toHaveBeenCalled();
  });

  it("surfaces transcription errors and releases the microphone", async () => {
    apiRequest.mockResolvedValue({ json: async () => ({ error: "Cloud unavailable" }) });
    await act(async () => { voice.startListening(); });
    await act(async () => {
      voice.stopListening();
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(voice.error).toBe("Cloud unavailable");
    expect(voice.transcript).toBe("");
    expect(stopTrack).toHaveBeenCalled();
  });

  it("releases a stream if recording is cancelled while permission is pending", async () => {
    let resolveStream!: (stream: unknown) => void;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(new Promise(resolve => { resolveStream = resolve; }));
    await act(async () => { voice.startListening(); });
    await act(async () => { voice.stopListening(); });
    await act(async () => { resolveStream({ getTracks: () => [{ stop: stopTrack }] }); });
    expect(stopTrack).toHaveBeenCalled();
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
