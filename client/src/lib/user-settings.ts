import {
  DEFAULT_USER_SETTINGS,
  userSettingsPatchSchema,
  userSettingsSchema,
  type UserSettings,
  type UserSettingsPatch,
} from "@shared/user-settings";

const legacySettingsKey = "meowstic-settings";

function getLegacySettingsPatch(): UserSettingsPatch | null {
  try {
    const stored = localStorage.getItem(legacySettingsKey);
    if (!stored) return null;

    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

    const legacy = parsed as Record<string, unknown>;
    const patch: Partial<UserSettings> = {};
    for (const key of Object.keys(DEFAULT_USER_SETTINGS) as Array<keyof UserSettings>) {
      if (!Object.prototype.hasOwnProperty.call(legacy, key)) continue;
      const result = userSettingsPatchSchema.safeParse({ [key]: legacy[key] });
      if (result.success) Object.assign(patch, result.data);
    }

    const result = userSettingsPatchSchema.safeParse(patch);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export class UserSettingsMigrationError extends Error {
  constructor(readonly legacyPatch: UserSettingsPatch) {
    super("Could not migrate existing settings");
  }
}

export async function getUserSettings(): Promise<UserSettings> {
  const response = await fetch("/api/settings");
  if (!response.ok) throw new Error("Failed to load settings");

  const snapshot = await response.json() as {
    settings: unknown;
    hasSavedSettings: boolean;
  };
  const parsedSettings = userSettingsSchema.safeParse(snapshot.settings);
  if (!parsedSettings.success) throw new Error("Received invalid settings");

  if (snapshot.hasSavedSettings) {
    localStorage.removeItem(legacySettingsKey);
    return parsedSettings.data;
  }

  const legacyPatch = getLegacySettingsPatch();
  if (!legacyPatch) return parsedSettings.data;

  try {
    const migrated = await updateUserSettings(legacyPatch);
    localStorage.removeItem(legacySettingsKey);
    return migrated;
  } catch {
    throw new UserSettingsMigrationError(legacyPatch);
  }
}

export async function updateUserSettings(patch: unknown): Promise<UserSettings> {
  const parsedPatch = userSettingsPatchSchema.safeParse(patch);
  if (!parsedPatch.success) throw new Error("Invalid settings");

  const response = await fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsedPatch.data),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Failed to save settings");
  }

  const body = await response.json() as { settings: unknown };
  const parsedSettings = userSettingsSchema.safeParse(body.settings);
  if (!parsedSettings.success) throw new Error("Received invalid settings");
  return parsedSettings.data;
}

export async function getModelPreference(): Promise<UserSettings["model"]> {
  try {
    return (await getUserSettings()).model;
  } catch {
    return getLegacySettingsPatch()?.model ?? DEFAULT_USER_SETTINGS.model;
  }
}
