import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express, { type Express } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_USER_SETTINGS } from "../shared/user-settings";
import userSettingsRouter from "../server/routes/user-settings";
import { userSettingsManager } from "../server/services/user-settings-manager";

describe("user settings route", () => {
  let app: Express;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const userId = req.header("x-test-user");
      (req as any).authStatus = {
        userId: userId ?? null,
        isGuest: !userId,
      };
      next();
    });
    app.use("/api/settings", userSettingsRouter);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/settings`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    vi.restoreAllMocks();
  });

  it("requires an authenticated user to read settings", async () => {
    const read = vi.spyOn(userSettingsManager, "getSettingsSnapshot");

    const response = await fetch(baseUrl);

    expect(response.status).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });

  it("rejects invalid settings before attempting to write", async () => {
    const write = vi.spyOn(userSettingsManager, "updateSettings");

    const response = await fetch(baseUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-test-user": "user-one" },
      body: JSON.stringify({ theme: "../../outside.json" }),
    });

    expect(response.status).toBe(400);
    expect(write).not.toHaveBeenCalled();
  });

  it("returns the authenticated user's settings snapshot", async () => {
    vi.spyOn(userSettingsManager, "getSettingsSnapshot").mockResolvedValue({
      settings: DEFAULT_USER_SETTINGS,
      hasSavedSettings: false,
    });

    const response = await fetch(baseUrl, { headers: { "x-test-user": "user-one" } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      settings: DEFAULT_USER_SETTINGS,
      hasSavedSettings: false,
    });
  });
});
