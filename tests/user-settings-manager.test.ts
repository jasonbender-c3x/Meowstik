import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_USER_SETTINGS,
  UserSettingsManager,
} from "../server/services/user-settings-manager";

describe("user-settings-manager", () => {
  let dataDirectory: string;
  let manager: UserSettingsManager;

  beforeEach(async () => {
    dataDirectory = await mkdtemp(path.join(os.tmpdir(), "meowstik-user-settings-"));
    manager = new UserSettingsManager(dataDirectory);
  });

  afterEach(async () => {
    await rm(dataDirectory, { recursive: true, force: true });
  });

  it("returns defaults and persists validated settings per user", async () => {
    expect(await manager.getSettingsSnapshot("user-one")).toEqual({
      settings: DEFAULT_USER_SETTINGS,
      hasSavedSettings: false,
    });

    const updated = await manager.updateSettings("user-one", {
      theme: "dark",
      ttsSpeed: 1.5,
    });

    expect(updated).toMatchObject({ theme: "dark", ttsSpeed: 1.5 });
    expect(await manager.getSettingsSnapshot("user-one")).toEqual({
      settings: updated,
      hasSavedSettings: true,
    });
    expect(await manager.getSettings("user-two")).toEqual(DEFAULT_USER_SETTINGS);

    const savedFile = await readFile(manager.getFilePath("user-one"), "utf8");
    expect(JSON.parse(savedFile)).toEqual(updated);
  });

  it("preserves concurrent partial updates", async () => {
    await Promise.all([
      manager.updateSettings("user-one", { theme: "light" }),
      manager.updateSettings("user-one", { notifications: false }),
    ]);

    expect(await manager.getSettings("user-one")).toMatchObject({
      theme: "light",
      notifications: false,
    });
  });

  it("rejects unsupported, malformed, and out-of-range values", async () => {
    await expect(manager.updateSettings("user-one", { theme: "custom" })).rejects.toThrow();
    await expect(manager.updateSettings("user-one", { ttsSpeed: 5 })).rejects.toThrow();
    await expect(manager.updateSettings("user-one", { unexpected: true })).rejects.toThrow();
    await expect(manager.updateSettings("user-one", {})).rejects.toThrow();
  });

  it("does not use user identifiers as filesystem paths", () => {
    const filePath = manager.getFilePath("../../outside/settings");
    expect(path.dirname(filePath)).toBe(dataDirectory);
    expect(path.basename(filePath)).toMatch(/^[a-f0-9]{64}\.json$/);
  });
});
