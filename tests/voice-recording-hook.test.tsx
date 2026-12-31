// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVoiceRecording } from "../client/src/hooks/use-voice-recording";

class FakeMediaRecorder {
  static isTypeSupported = (mimeType: string) => mimeType.startsWith("audio/webm");
  state: RecordingState = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  start() {
    this.state = "recording";
    FakeMediaRecorder.instances.push(this);
  }

  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["segment"]) });
    this.onstop?.();
  }

  static instances: FakeMediaRecorder[] = [];
}

describe("useVoiceRecording", () => {
  let root: Root;
  let container: HTMLDivElement;
  let mediaDevicesDescriptor: PropertyDescriptor | undefined;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (mediaDevicesDescriptor) {
      Object.defineProperty(navigator, "mediaDevices", mediaDevicesDescriptor);
    } else {
      delete (navigator as { mediaDevices?: MediaDevices }).mediaDevices;
    }
    mediaDevicesDescriptor = undefined;
    FakeMediaRecorder.instances = [];
  });

  it("rotates local recording into upload-sized segments without uploading until stop", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    mediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }) },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    let recording!: ReturnType<typeof useVoiceRecording>;
    function Consumer() {
      recording = useVoiceRecording(1_000);
      return null;
    }

    container = document.createElement("div");
    root = createRoot(container);
    await act(async () => { root.render(<Consumer />); });
    await act(async () => { await recording.startRecording(); });
    expect(FakeMediaRecorder.instances).toHaveLength(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(FakeMediaRecorder.instances).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stopTrack).not.toHaveBeenCalled();

    let segments: Blob[] = [];
    await act(async () => { segments = await recording.stopRecording(); });
    expect(segments).toHaveLength(2);
    expect(segments.every(segment => segment.type === "audio/webm;codecs=opus")).toBe(true);
    expect(stopTrack).toHaveBeenCalledOnce();
  });
});
