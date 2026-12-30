import { beforeEach, describe, expect, it, vi } from "vitest";

const page = {
  mouse: { click: vi.fn(), wheel: vi.fn(), move: vi.fn() },
  keyboard: { type: vi.fn(), press: vi.fn() },
  screenshot: vi.fn(async () => Buffer.from("frame")),
};
const browser = { close: vi.fn(async () => undefined) };

vi.mock("playwright", () => ({
  chromium: {
    launch: vi.fn(async () => browser),
  },
}));

import { NativeBrowserSessionService } from "../server/services/native-browser-session";

describe("NativeBrowserSessionService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("binds sessions to their owner and defaults to human control", async () => {
    const service = new NativeBrowserSessionService();
    const context = { newPage: vi.fn(async () => page) };
    (browser as any).newContext = vi.fn(async () => context);

    await expect(service.createSession("browser-1", "owner-1")).resolves.toMatchObject({
      id: "browser-1",
      controlMode: "user",
    });
    expect(service.ownsSession("browser-1", "owner-1")).toBe(true);
    expect(service.ownsSession("browser-1", "owner-2")).toBe(false);
    await expect(service.executeAction("browser-1", "owner-1", {
      name: "computer_click",
      args: { x: 1, y: 2 },
    })).resolves.toMatchObject({ success: false, error: "AI does not have control" });
  });

  it("executes AI input only after an explicit handoff", async () => {
    const service = new NativeBrowserSessionService();
    const context = { newPage: vi.fn(async () => page) };
    (browser as any).newContext = vi.fn(async () => context);
    await service.createSession("browser-2", "owner-1");

    expect(service.setControlMode("browser-2", "owner-2", "ai")).toBe(false);
    expect(service.setControlMode("browser-2", "owner-1", "ai")).toBe(true);
    await expect(service.executeAction("browser-2", "owner-1", {
      name: "computer_click",
      args: { x: 10, y: 20 },
    })).resolves.toMatchObject({ success: true });
    expect(page.mouse.click).toHaveBeenCalledWith(10, 20, { button: "left" });
  });

  it("closes an existing browser before replacing a session", async () => {
    const service = new NativeBrowserSessionService();
    const context = { newPage: vi.fn(async () => page) };
    (browser as any).newContext = vi.fn(async () => context);

    await service.createSession("browser-1", "owner-1");
    await service.createSession("browser-1", "owner-1");

    expect(browser.close).toHaveBeenCalledTimes(1);
    expect(service.ownsSession("browser-1", "owner-1")).toBe(true);
  });
});
