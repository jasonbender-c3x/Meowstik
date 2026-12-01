import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const extensionPath = new URL("../browser-extension/", import.meta.url);
const readExtensionFile = (path: string) =>
  readFileSync(new URL(path, extensionPath), "utf8");

describe("browser extension branding", () => {
  it("uses Meowstik in the manifest", () => {
    const manifest = JSON.parse(readExtensionFile("manifest.json"));
    expect(manifest.name).toBe("Meowstik AI Assistant");
    expect(manifest.description).toMatch(/browser bridge.*side-panel/i);
    expect(manifest.action.default_title).toBe("Meowstik AI");
  });

  it("exports the chat with Meowstik branding", async () => {
    const message = {
      classList: { contains: (name: string) => name === "user-message" },
      innerText: "Hello",
    };
    const elements: Record<string, unknown> = {
      "chat-messages": { querySelectorAll: () => [message] },
      "user-input": { addEventListener: vi.fn() },
      "send-btn": { addEventListener: vi.fn() },
    };
    const sendMessage = vi.fn();
    const window: { meowstikUI?: { exportCurrentChat: () => Promise<void> } } = {};
    runInNewContext(readExtensionFile("side_panel/popup.js"), {
      document: {
        getElementById: (id: string) => elements[id] ?? null,
        addEventListener: (_event: string, callback: () => void) => callback(),
      },
      window,
      chrome: { runtime: { onMessage: { addListener: vi.fn() }, sendMessage } },
      console,
    });

    expect(window.meowstikUI).toBeDefined();
    await window.meowstikUI!.exportCurrentChat();
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "download_file",
        content: expect.stringMatching(/^# Meowstik - Chat Export\n[\s\S]*### USER\nHello\n$/),
        filename: expect.stringMatching(/^meowstik_export_.+\.md$/),
      }),
      expect.any(Function),
    );
  });

  it("uses a Meowstik fallback download filename", () => {
    const download = vi.fn();
    let listener: (message: unknown, sender: unknown, respond: () => void) => void = () => {};
    runInNewContext(readExtensionFile("background/service-worker.js"), {
      chrome: {
        runtime: { onMessage: { addListener: (fn: typeof listener) => { listener = fn; } } },
        commands: { onCommand: { addListener: vi.fn() } },
        downloads: { download },
      },
      btoa,
      unescape,
      encodeURIComponent,
    });
    listener({ type: "download_file", content: "Hello" }, {}, vi.fn());
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "meowstik_export.md" }),
      expect.any(Function),
    );
  });
});
