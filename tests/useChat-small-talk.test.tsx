import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const tts = vi.hoisted(() => ({
  enqueueSpeech: vi.fn(),
  enqueueAudio: vi.fn(),
  stopSpeaking: vi.fn(),
  shouldPlayHDAudio: vi.fn(() => true),
  unlockAudio: vi.fn(async () => {}),
  verbosityMode: "normal" as const,
}));
vi.mock("@/contexts/tts-context", () => ({ useTTS: () => tts }));

import { useChat } from "../client/src/features/chat/useChat";

describe("chat small-talk handoff", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("plays the previous bridge once and stops it before streaming the answer", async () => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.clear();
    const encoder = new TextEncoder();
    const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
    const savedMessage = { id: "saved", role: "ai", content: "Answer.", createdAt: new Date().toISOString() };
    const first = event({ text: "Answer. " }) + event({
      done: true, savedMessage, nextTurnSmallTalk: ["[style: warm] Let's continue."],
    });
    const second = event({ text: "Next answer. " }) + event({ done: true, savedMessage });
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (!init?.method) return { ok: true, json: async () => ({ messages: [] }) };
      const current = ++posts;
      let read = false;
      return {
        ok: true,
        body: { getReader: () => ({ read: async () => {
          if (read) return { done: true };
          read = true;
          if (current === 2) await wait;
          return { done: false, value: encoder.encode(current === 1 ? first : second) };
        } }) },
      };
    }));
    let chat!: ReturnType<typeof useChat>;
    function Consumer() {
      chat = useChat({
        currentChatId: "chat-1", chats: [], chatsLoaded: true,
        handleNewChat: async () => null, loadChats: async () => {},
        setIsWorkbenchOpen: () => {}, setWorkbenchTab: () => {},
      });
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => { root.render(<Consumer />); });
    await act(async () => { await chat.handleSendMessage("First"); });
    tts.enqueueSpeech.mockClear();
    tts.stopSpeaking.mockClear();
    let pending!: Promise<void>;
    await act(async () => {
      pending = chat.handleSendMessage("Second");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tts.enqueueSpeech).toHaveBeenCalledWith("[style: warm] Let's continue.");
    expect(chat.isLoading).toBe(true);
    await act(async () => { release(); await pending; });
    expect(tts.stopSpeaking).toHaveBeenCalledTimes(2);
    expect(tts.enqueueSpeech).toHaveBeenCalledWith("Next answer.");
    expect(chat.isLoading).toBe(false);
    await act(async () => { root.unmount(); });
  });
});
