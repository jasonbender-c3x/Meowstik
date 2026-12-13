import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

const panelHtml = readFileSync("browser-extension/side_panel/index.html", "utf8");
const panelScript = readFileSync("browser-extension/side_panel/popup.js", "utf8");
const workerScript = readFileSync("browser-extension/background/service-worker.js", "utf8");

describe("extension side panel", () => {
  function createPanel(removeIds: string[] = []) {
    const dom = new JSDOM(panelHtml, { runScripts: "outside-only" });
    const { window } = dom;
    removeIds.forEach(id => window.document.getElementById(id)?.remove());
    let listener: (message: any) => void = () => {};
    const sendMessage = vi.fn((message, callback) => {
      if (message.type === "get_connection_status") {
        callback({ connected: true, wsUrl: "wss://example.com/api/extension/connect" });
      } else if (message.type === "set_server_url") {
        callback({ connected: false });
      } else if (message.type === "download_file") {
        callback({ success: true });
      } else {
        callback?.();
      }
    });
    (window as any).chrome = {
      runtime: { sendMessage, onMessage: { addListener: (fn: typeof listener) => { listener = fn; } } },
    };
    const errors = vi.spyOn(window.console, "error");
    window.eval(panelScript);
    window.document.dispatchEvent(new window.Event("DOMContentLoaded"));
    return { dom, window, sendMessage, listener, errors };
  }

  it("initializes, switches tabs, saves the URL, and displays live status", () => {
    const { dom, window, sendMessage, listener, errors } = createPanel();
    const document = window.document;
    const url = document.getElementById("server-url") as HTMLInputElement;
    expect(url.value).toBe("wss://example.com/api/extension/connect");
    expect(document.querySelector(".status-text")?.textContent).toBe("Connected");
    (document.querySelector('[data-tab="settings"]') as HTMLElement).click();
    expect(document.getElementById("settings-tab")?.classList.contains("hidden")).toBe(false);
    url.value = " https://example.org ";
    document.getElementById("connect-btn")?.click();
    expect(sendMessage).toHaveBeenCalledWith(
      { type: "set_server_url", url: "https://example.org" }, expect.any(Function),
    );
    expect(sendMessage.mock.calls.filter(([message]) => message.type === "get_connection_status")).toHaveLength(2);
    listener({ type: "connection_status", connected: false });
    expect(document.querySelector(".status-text")?.textContent).toBe("Disconnected");
    expect(document.querySelector(".status-dot")?.classList.contains("disconnected")).toBe(true);
    expect(errors).not.toHaveBeenCalled();
    dom.window.close();
  });

  it("sends chat, receives responses, and exports Markdown", () => {
    const { dom, window, sendMessage, listener } = createPanel();
    const input = window.document.getElementById("chat-input") as HTMLTextAreaElement;
    input.value = " Hello ";
    window.document.getElementById("send-btn")?.click();
    expect(sendMessage).toHaveBeenCalledWith({ type: "process_chat", content: "Hello" }, expect.any(Function));
    expect(input.value).toBe("");
    listener({ type: "new_ai_response", content: "Hi" });
    window.document.getElementById("export-btn")?.click();
    const download = sendMessage.mock.calls.find(([message]) => message.type === "download_file")?.[0];
    expect(download.content).toContain("### USER\nHello");
    expect(download.content).toContain("### AI\nHi");
    expect(download.filename).toMatch(/\.md$/);
    dom.window.close();
  });

  it("tolerates missing optional elements and an unavailable chat handler", () => {
    const { dom, window, sendMessage, listener } = createPanel([
      "send-btn", "chat-input", "chat-messages", "export-btn", "status-indicator",
      "connection-status", "server-url", "save-settings-btn", "connect-btn",
    ]);
    expect(() => listener({ type: "new_ai_response", content: "Hi" })).not.toThrow();
    expect(sendMessage).toHaveBeenCalledWith({ type: "get_connection_status" }, expect.any(Function));
    dom.window.close();

    const panel = createPanel();
    panel.sendMessage.mockImplementation((message, callback) => {
      if (message.type === "process_chat") {
        (panel.window as any).chrome.runtime.lastError = { message: "No receiver" };
        callback();
        delete (panel.window as any).chrome.runtime.lastError;
      }
    });
    (panel.window.document.getElementById("chat-input") as HTMLTextAreaElement).value = "Hello";
    panel.window.document.getElementById("send-btn")?.click();
    expect(panel.window.document.getElementById("status-indicator")?.innerText).toBe("Chat is unavailable.");
    panel.dom.window.close();
  });
});

describe("extension background connection", () => {
  it("loads settings, reconnects, reports socket changes, and preserves downloads", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      static OPEN = 1;
      readyState = 0;
      handlers: Record<string, (event?: any) => void> = {};
      send = vi.fn();
      close = vi.fn();
      constructor(public url: string) { sockets.push(this); }
      addEventListener(type: string, callback: (event?: any) => void) { this.handlers[type] = callback; }
      emit(type: string, event?: any) { this.handlers[type](event); }
    }
    let handler: (message: any, sender: unknown, respond: (response: any) => void) => boolean;
    const storage = {
      get: vi.fn().mockResolvedValue({ wsUrl: "wss://old.example/api/extension/connect" }),
      set: vi.fn().mockResolvedValue(undefined),
    };
    const sendMessage = vi.fn((_message, callback) => callback());
    const download = vi.fn((_options, callback) => callback(42));
    runInNewContext(workerScript, {
      URL, WebSocket: FakeSocket, setInterval: vi.fn(), clearInterval: vi.fn(), btoa, unescape, encodeURIComponent,
      chrome: {
        storage: { local: storage },
        runtime: { onMessage: { addListener: (fn: typeof handler) => { handler = fn; } }, sendMessage },
        commands: { onCommand: { addListener: vi.fn() } },
        downloads: { download },
      },
    });
    const request = (message: object) => new Promise<any>(resolve => handler(message, {}, resolve));
    expect(await request({ type: "get_connection_status" })).toEqual({
      connected: false, wsUrl: "wss://old.example/api/extension/connect",
    });
    sockets[0].readyState = FakeSocket.OPEN;
    sockets[0].emit("open");
    expect((await request({ type: "get_connection_status" })).connected).toBe(true);
    expect(JSON.parse(sockets[0].send.mock.calls[0][0]).type).toBe("extension_connected");
    sockets[0].emit("message", { data: JSON.stringify({ id: "request-1", type: "tab_control" }) });
    expect(JSON.parse(sockets[0].send.mock.calls[1][0])).toEqual({
      id: "request-1", error: "Request not supported by this extension.",
    });
    expect(() => sockets[0].emit("message", { data: "not json" })).not.toThrow();
    expect(await request({ type: "set_server_url", url: "https://new.example" })).toEqual({
      connected: false, wsUrl: "wss://new.example/api/extension/connect",
    });
    expect(storage.set).toHaveBeenCalledWith({ wsUrl: "wss://new.example/api/extension/connect" });
    expect(sockets[0].close).toHaveBeenCalled();
    sockets[1].emit("open");
    sockets[0].emit("close");
    expect((await request({ type: "get_connection_status" })).connected).toBe(true);
    sockets[1].emit("close");
    expect((await request({ type: "get_connection_status" })).connected).toBe(false);
    expect((await request({ type: "set_server_url", url: "javascript:alert(1)" })).error).toBeTruthy();
    expect(storage.set).toHaveBeenCalledTimes(1);
    expect(await request({ type: "download_file", content: "Hello", filename: "chat.md" })).toEqual({ success: true, id: 42 });
    expect(download).toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "connection_status", connected: true }), expect.any(Function));
  });
});
