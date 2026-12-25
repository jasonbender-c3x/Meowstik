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
  toast: vi.fn(),
}));

vi.mock("@/hooks/use-voice", () => ({
  useVoice: () => mocks.voiceState,
}));

vi.mock("@/contexts/tts-context", () => ({
  useTTS: () => ({
    isSpeaking: false,
    pauseSpeaking: vi.fn(),
    resumeSpeaking: vi.fn(),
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
    mocks.voiceState.startListening.mockClear();
    mocks.voiceState.stopListening.mockClear();
    mocks.voiceState.resetTranscript.mockClear();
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
});
