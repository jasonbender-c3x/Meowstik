import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const script = readFileSync("browser-extension/content/gemini.js", "utf8");
const worker = readFileSync("browser-extension/background/service-worker.js", "utf8");

afterEach(() => vi.useRealTimers());

function page() {
  vi.useFakeTimers();
  const dom = new JSDOM(`<!doctype html><body>
    <rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>
    <button aria-label="Use microphone"></button><button aria-label="Send message"></button>
  </body>`, { url: "https://gemini.google.com/app", runScripts: "outside-only" });
  const { window } = dom;
  (window as any).Date = Date;
  const doc = window.document;
  const original = window.EventTarget.prototype.addEventListener;
  window.EventTarget.prototype.addEventListener = function(type: string, listener: any, options?: any) {
    if (type === "click" && (this as HTMLElement).textContent === "Start hands-free request") {
      return original.call(this, type, () => listener({ isTrusted: true }), options);
    }
    return original.call(this, type, listener, options);
  };
  const sendMessage = vi.fn().mockResolvedValue({ audio: ["YWJj"] });
  (window as any).chrome = { runtime: { sendMessage } };
  (window as any).Audio = class {
    onended = () => {};
    onerror = () => {};
    play() { queueMicrotask(() => this.onended()); return Promise.resolve(); }
    pause() {}
  };
  const input = doc.querySelector(".ql-editor") as HTMLElement;
  (doc as any).execCommand = vi.fn((_command, _ui, value) => {
    input.textContent = value + input.textContent;
    return true;
  });
  window.eval(script);
  const start = Array.from(doc.querySelectorAll("button")).find(el => el.textContent === "Start hands-free request")!;
  const microphone = doc.querySelector('[aria-label="Use microphone"]') as HTMLButtonElement;
  const send = doc.querySelector('[aria-label="Send message"]') as HTMLButtonElement;
  const submitted = vi.fn();
  send.addEventListener("click", submitted);
  return { dom, doc, input, start, microphone, send, submitted, sendMessage };
}

function dictate(p: ReturnType<typeof page>, text = "Open a file") {
  p.start.click();
  p.microphone.setAttribute("aria-label", "Stop recording");
  vi.advanceTimersByTime(250);
  p.input.textContent = text;
  p.microphone.setAttribute("aria-label", "Use microphone");
  vi.advanceTimersByTime(1500);
}

describe("Gemini hands-free extension", () => {
  it("submits once and speaks only a completed new response", async () => {
    const p = page();
    dictate(p);
    expect(p.submitted).toHaveBeenCalledTimes(1);
    p.doc.body.insertAdjacentHTML("beforeend", '<user-query></user-query><button aria-label="Stop response"></button><model-response><div class="markdown"></div></model-response>');
    const markdown = p.doc.querySelector(".markdown") as HTMLElement;
    markdown.innerText = "Streaming answer";
    vi.advanceTimersByTime(1000);
    expect(p.sendMessage).not.toHaveBeenCalled();
    markdown.innerText = "Completed answer";
    p.doc.querySelector('[aria-label="Stop response"]')!.remove();
    vi.advanceTimersByTime(250);
    expect(p.sendMessage).toHaveBeenCalledTimes(1);
    expect(p.sendMessage).toHaveBeenCalledWith({ type: "gemini_speech", text: "Completed answer" });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(p.doc.querySelector('[role="status"]')?.textContent).toBe("Finished.");
    vi.advanceTimersByTime(3000);
    expect(p.submitted).toHaveBeenCalledTimes(1);
    expect(p.sendMessage).toHaveBeenCalledTimes(1);
    p.dom.window.close();
  });

  it("adds the opt-in desktop mention to the same submission", () => {
    const p = page();
    (p.doc.querySelector('input[type="checkbox"]') as HTMLInputElement).checked = true;
    dictate(p);
    expect(p.input.textContent).toBe("@desktop commander Open a file");
    expect(p.submitted).toHaveBeenCalledTimes(1);
    p.dom.window.close();
  });

  it("does not submit if the desktop mention cannot be inserted", () => {
    const p = page();
    (p.doc.querySelector('input[type="checkbox"]') as HTMLInputElement).checked = true;
    (p.doc as any).execCommand = () => false;
    dictate(p);
    expect(p.submitted).not.toHaveBeenCalled();
    expect(p.doc.querySelector('[role="status"]')?.textContent).toContain("request not submitted");
    p.dom.window.close();
  });

  it("does not submit when Gemini or the user submitted independently", () => {
    const p = page();
    p.start.click();
    p.microphone.setAttribute("aria-label", "Stop recording");
    vi.advanceTimersByTime(250);
    p.doc.body.insertAdjacentHTML("beforeend", "<user-query></user-query>");
    p.input.textContent = "Already submitted";
    p.microphone.setAttribute("aria-label", "Use microphone");
    vi.advanceTimersByTime(2000);
    expect(p.submitted).not.toHaveBeenCalled();
    expect(p.doc.querySelector('[role="status"]')?.textContent).toContain("no additional submission");
    p.dom.window.close();
  });

  it("fails closed for missing controls, cancellation, and incomplete generation", () => {
    const p = page();
    p.input.textContent = "Existing draft";
    p.start.click();
    vi.advanceTimersByTime(2000);
    expect(p.submitted).not.toHaveBeenCalled();
    p.input.textContent = "";
    p.start.click();
    p.start.click();
    expect(p.doc.querySelector('[role="status"]')?.textContent).toContain("Stop Gemini’s microphone");
    p.input.textContent = "Cancelled";
    vi.advanceTimersByTime(2000);
    expect(p.submitted).not.toHaveBeenCalled();
    p.input.textContent = "";
    dictate(p);
    p.doc.body.insertAdjacentHTML("beforeend", '<model-response><div class="markdown">Partial</div></model-response>');
    vi.advanceTimersByTime(180001);
    expect(p.sendMessage).not.toHaveBeenCalled();
    p.dom.window.close();
  });
});

describe("Gemini speech routing", () => {
  it("accepts only Gemini top-frame requests and uses the configured speech endpoint", async () => {
    let handler: (message: any, sender: any, respond: (response: any) => void) => boolean;
    const fetch = vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ audioBase64: "YWJj", mimeType: "audio/mpeg" }),
    });
    class Socket {
      addEventListener() {}
    }
    runInNewContext(worker, {
      URL, TextEncoder, fetch, WebSocket: Socket, clearInterval, setInterval,
      chrome: {
        storage: { local: { get: async () => ({ wsUrl: "wss://meow.example/api/extension/connect" }) } },
        runtime: { onMessage: { addListener: (fn: typeof handler) => { handler = fn; } }, sendMessage: vi.fn() },
        commands: { onCommand: { addListener: vi.fn() } },
      },
    });
    const request = (text: string, sender: object) => new Promise<any>(resolve => handler({ type: "gemini_speech", text }, sender, resolve));
    expect((await request("secret", { frameId: 0, url: "https://example.com" })).error).toBeTruthy();
    expect((await request("secret", { frameId: 1, url: "https://gemini.google.com/app" })).error).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    const result = await request("hello", { frameId: 0, url: "https://gemini.google.com/app" });
    expect(result.audio).toEqual(["YWJj"]);
    expect(fetch).toHaveBeenCalledWith("https://meow.example/api/tts/generate", expect.objectContaining({
      method: "POST", credentials: "include", body: JSON.stringify({ text: "hello" }),
    }));
    expect((await request("x".repeat(20001), { frameId: 0, url: "https://gemini.google.com/app" })).error).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    const longResult = await request("hello ".repeat(600), { frameId: 0, url: "https://gemini.google.com/app" });
    expect(longResult.audio).toEqual(["YWJj", "YWJj"]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
