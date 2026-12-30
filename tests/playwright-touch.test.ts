import express from "express";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { browser, page } = vi.hoisted(() => {
  const page = {
    goto: vi.fn(async () => undefined),
    title: vi.fn(async () => "Kiosk"),
    url: vi.fn(() => "http://example.com/"),
    mouse: {
      move: vi.fn(async () => undefined),
      click: vi.fn(async () => undefined),
    },
    touchscreen: { tap: vi.fn(async () => undefined) },
  };
  const context = { newPage: vi.fn(async () => page) };
  const browser = {
    close: vi.fn(async () => undefined),
    newContext: vi.fn(async () => context),
  };

  return { browser, page };
});

vi.mock("playwright", () => ({
  chromium: { launch: vi.fn(async () => browser) },
}));

import playwrightRouter from "../server/routes/playwright";

describe("Playwright touch endpoint", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use(playwrightRouter);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("moves the mouse to the touched point and clicks there", async () => {
    const sessionId = `kiosk-${Date.now()}`;
    const navigateResponse = await fetch(`${baseUrl}/navigate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, url: "http://example.com" }),
    });
    expect(navigateResponse.status).toBe(200);

    const response = await fetch(`${baseUrl}/touch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, x: 432, y: 215 }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, sessionId });
    expect(page.mouse.move).toHaveBeenCalledWith(432, 215);
    expect(page.mouse.click).toHaveBeenCalledWith(432, 215);
    expect(page.mouse.move.mock.invocationCallOrder[0]).toBeLessThan(
      page.mouse.click.mock.invocationCallOrder[0],
    );
    expect(page.touchscreen.tap).not.toHaveBeenCalled();
  });
});
