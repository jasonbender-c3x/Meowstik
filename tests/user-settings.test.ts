import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_USER_SETTINGS } from "../shared/user-settings";
import { getUserSettings, UserSettingsMigrationError } from "../client/src/lib/user-settings";

function response(body: unknown) {
  return { ok: true, json: async () => body };
}

describe("client user settings", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("migrates supported legacy preferences and removes the old value after saving", async () => {
    localStorage.setItem("meowstic-settings", JSON.stringify({
      model: "flash",
      theme: "dark",
      unknownSetting: "ignored",
    }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ settings: DEFAULT_USER_SETTINGS, hasSavedSettings: false }))
      .mockResolvedValueOnce(response({
        settings: { ...DEFAULT_USER_SETTINGS, model: "flash", theme: "dark" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const settings = await getUserSettings();

    expect(settings).toMatchObject({ model: "flash", theme: "dark" });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ model: "flash", theme: "dark" });
    expect(localStorage.getItem("meowstic-settings")).toBeNull();
  });

  it("keeps legacy settings available and surfaces a failed migration", async () => {
    localStorage.setItem("meowstic-settings", JSON.stringify({ model: "flash" }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ settings: DEFAULT_USER_SETTINGS, hasSavedSettings: false }))
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Write failed" }) });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getUserSettings()).rejects.toBeInstanceOf(UserSettingsMigrationError);
    expect(localStorage.getItem("meowstic-settings")).not.toBeNull();
  });
});
