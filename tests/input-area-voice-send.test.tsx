import * as React from "react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  voiceState: {
    isListening: false,
    transcript: "" as string,
    isSupported: true,
    startListening: vi.fn(),
    stopListening: vi.fn(),
    resetTranscript: vi.fn(),
    error: null as string | null,
  },
  voiceRecording: {
    isRecording: false,
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
    clearRecording: vi.fn(),
  },
  transcribeVoiceRecording: vi.fn(),
  pauseSpeaking: vi.fn(),
  resumeSpeaking: vi.fn(),
  skipSpeaking: vi.fn(),
  stopSpeaking: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/hooks/use-voice", () => ({
  useVoice: () => mocks.voiceState,
}));

vi.mock("@/hooks/use-voice-recording", () => ({
  useVoiceRecording: () => mocks.voiceRecording,
  transcribeVoiceRecording: (...args: unknown[]) => mocks.transcribeVoiceRecording(...args),
}));

vi.mock("@/contexts/tts-context", () => ({
  useTTS: () => ({
    isSpeaking: false,
    isPaused: false,
    pauseSpeaking: mocks.pauseSpeaking,
    resumeSpeaking: mocks.resumeSpeaking,
    skipSpeaking: mocks.skipSpeaking,
    stopSpeaking: mocks.stopSpeaking,
  }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

import { ChatInputArea } from "../client/src/components/chat/input-area";

describe("ChatInputArea voice sends", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { React });
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
      configurable: true,
      value: true,
    });
    mocks.voiceState.isListening = false;
    mocks.voiceState.transcript = "";
    mocks.voiceState.error = null;
    mocks.voiceRecording.isRecording = false;
    mocks.voiceRecording.startRecording.mockClear();
    mocks.voiceRecording.stopRecording.mockReset().mockResolvedValue([new Blob(["recording"], { type: "audio/webm" })]);
    mocks.voiceRecording.clearRecording.mockClear();
    mocks.transcribeVoiceRecording.mockReset().mockResolvedValue("Cloud transcription");
    mocks.pauseSpeaking.mockClear();
    mocks.resumeSpeaking.mockClear();
    mocks.skipSpeaking.mockClear();
    mocks.stopSpeaking.mockClear();
    mocks.voiceState.startListening.mockClear();
    mocks.voiceState.stopListening.mockReset().mockImplementation(() => {
      mocks.voiceState.isListening = false;
    });
    mocks.voiceState.resetTranscript.mockReset().mockImplementation(() => {
      mocks.voiceState.transcript = "";
    });
    mocks.toast.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (navigator as { mediaDevices?: MediaDevices }).mediaDevices;
  });

  it("sends edits made to the dictated draft", async () => {
    const onSend = vi.fn();
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });

    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });

    mocks.voiceState.transcript = "call Alice";
    render();

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, "call Carol");
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    mocks.voiceState.transcript = "call Alice send";
    render();

    expect(onSend).toHaveBeenCalledWith("call Carol", []);
  });

  it("uses the batch transcript when a magic phrase sends the voice turn", async () => {
    const onSend = vi.fn();
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.isListening = true;
    mocks.voiceState.transcript = "Check the weather send";
    mocks.voiceRecording.isRecording = true;

    await act(async () => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
      await Promise.resolve();
    });

    expect(mocks.transcribeVoiceRecording).toHaveBeenCalledOnce();
    expect(onSend).toHaveBeenCalledWith("Cloud transcription", []);
  });

  it("prevents duplicate sends and preserves edits while cloud transcription is pending", async () => {
    const onSend = vi.fn();
    let resolveTranscription!: (transcript: string) => void;
    mocks.transcribeVoiceRecording.mockReturnValue(new Promise(resolve => {
      resolveTranscription = resolve;
    }));
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.isListening = true;
    mocks.voiceState.transcript = "Check the weather send";
    mocks.voiceRecording.isRecording = true;
    render();

    act(() => {
      container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')?.focus();
      container.querySelector<HTMLButtonElement>('[data-testid="button-send"]')?.click();
    });
    expect(onSend).not.toHaveBeenCalled();

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, "New draft");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      resolveTranscription("Cloud transcription");
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    expect(onSend).toHaveBeenCalledOnce();
    expect(onSend).toHaveBeenCalledWith("Cloud transcription", []);
    expect(textarea.value).toBe("New draft");
  });

  it.each([
    ["Check the weather.Send.", "Check the weather"],
    ["Check the weather. Send.", "Check the weather"],
  ])("sends a period-separated command from %s", (transcript, expected) => {
    const onSend = vi.fn();
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.transcript = transcript;
    render();
    expect(onSend).toHaveBeenCalledWith(expected, []);
  });

  it("removes a command before joining it to an edited draft without punctuation", () => {
    const onSend = vi.fn();
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.transcript = "Call Alice.";
    render();
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, "Call Carol");
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    mocks.voiceState.transcript = "Call Alice.Send.";
    render();
    expect(onSend).toHaveBeenCalledWith("Call Carol", []);
  });

  it("removes a command split across transcript updates", () => {
    const onSend = vi.fn();
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.transcript = "Call Carol. Se";
    render();
    mocks.voiceState.transcript = "Call Carol. Send.";
    render();
    expect(onSend).toHaveBeenCalledWith("Call Carol", []);
  });

  it.each([
    ["Hi", "Hi"],
    ["Note: Hey Meowstik. call Alice", "Note: call Alice"],
  ])("rebases dictated text after editing the preceding draft to %s", (edited, expected) => {
    const onSend = vi.fn();
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')!;
    const edit = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, value);
      textarea.setSelectionRange(value.length, value.length);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    edit("Please: ");
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.transcript = "Hey Meowstik. call Alice";
    render();
    edit(edited);
    mocks.voiceState.transcript = "Hey Meowstik. call Alice send";
    render();
    expect(onSend).toHaveBeenCalledWith(expected, []);
  });

  it("does not send without an auto-screenshot and tells the user", async () => {
    const onSend = vi.fn();
    const getDisplayMedia = vi.fn().mockRejectedValue(new Error("Permission denied"));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getDisplayMedia },
    });
    act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, "Keep this draft");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[title="Auto-screenshot: OFF"]')?.click();
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-send"]')?.click();
    });

    expect(getDisplayMedia).toHaveBeenCalledOnce();
    expect(onSend).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "Auto-screenshot failed",
      description: expect.stringContaining("message was not sent"),
    }));
    expect(textarea.value).toBe("Keep this draft");
  });

  it("preserves newer edits when a pending screenshot capture fails", async () => {
    const onSend = vi.fn();
    let rejectCapture!: (reason: Error) => void;
    const getDisplayMedia = vi.fn(() => new Promise<MediaStream>((_, reject) => {
      rejectCapture = reject;
    }));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getDisplayMedia },
    });
    act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')!;
    const edit = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, value);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    edit("Original draft");
    act(() => {
      container.querySelector<HTMLButtonElement>('[title="Auto-screenshot: OFF"]')?.click();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-send"]')?.click();
    });
    expect(getDisplayMedia).toHaveBeenCalledOnce();
    edit("Newer draft");
    await act(async () => rejectCapture(new Error("Permission denied")));
    expect(onSend).not.toHaveBeenCalled();
    expect(textarea.value).toBe("Newer draft");
  });

  it("restores the cleaned voice draft when capture fails without newer edits", async () => {
    const onSend = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getDisplayMedia: vi.fn().mockRejectedValue(new Error("Permission denied")) },
    });
    const render = () => act(() => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    render();
    act(() => {
      container.querySelector<HTMLButtonElement>('[title="Auto-screenshot: OFF"]')?.click();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="button-voice-input"]')?.click();
    });
    mocks.voiceState.transcript = "Check the weather.Send.";
    await act(async () => {
      root.render(createElement(ChatInputArea, { onSend, isLoading: false }));
    });
    expect(onSend).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLTextAreaElement>('[data-testid="input-chat-message"]')?.value)
      .toBe("Check the weather");
  });
});
