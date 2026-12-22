import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_USER_SETTINGS,
  userSettingsPatchSchema,
  userSettingsSchema,
  type UserSettings,
} from "../../shared/user-settings";

export { DEFAULT_USER_SETTINGS, userSettingsPatchSchema, userSettingsSchema } from "../../shared/user-settings";
export type { UserSettings } from "../../shared/user-settings";

const serviceDirectory = path.dirname(fileURLToPath(import.meta.url));

export class UserSettingsManager {
  private readonly updateQueues = new Map<string, Promise<void>>();

  constructor(private readonly dataDirectory = path.resolve(serviceDirectory, "../../data/user-settings")) {}

  getFilePath(userId: string): string {
    if (typeof userId !== "string" || userId.trim().length === 0 || userId.length > 256) {
      throw new Error("Invalid user identifier");
    }

    const filename = createHash("sha256").update(userId).digest("hex");
    return path.join(this.dataDirectory, `${filename}.json`);
  }

  async getSettings(userId: string): Promise<UserSettings> {
    return (await this.getSettingsSnapshot(userId)).settings;
  }

  async getSettingsSnapshot(userId: string): Promise<{ settings: UserSettings; hasSavedSettings: boolean }> {
    const filePath = this.getFilePath(userId);
    try {
      const contents = await fs.readFile(filePath, "utf8");
      return {
        settings: userSettingsSchema.parse(JSON.parse(contents)),
        hasSavedSettings: true,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return {
          settings: { ...DEFAULT_USER_SETTINGS },
          hasSavedSettings: false,
        };
      }
      throw error;
    }
  }

  async updateSettings(userId: string, input: unknown): Promise<UserSettings> {
    const patch = userSettingsPatchSchema.parse(input);
    const filePath = this.getFilePath(userId);
    const previous = this.updateQueues.get(filePath) ?? Promise.resolve();
    const update = previous.catch(() => {}).then(async () => {
      const current = await this.getSettings(userId);
      const next = userSettingsSchema.parse({ ...current, ...patch });
      await fs.mkdir(this.dataDirectory, { recursive: true, mode: 0o700 });

      const tempPath = `${filePath}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(tempPath, `${JSON.stringify(next, null, 2)}\n`, {
          encoding: "utf8",
          mode: 0o600,
          flag: "wx",
        });
        await fs.rename(tempPath, filePath);
        await fs.chmod(filePath, 0o600).catch(() => {});
      } finally {
        await fs.unlink(tempPath).catch(() => {});
      }

      return next;
    });
    const queue = update.then(() => undefined, () => undefined);
    this.updateQueues.set(filePath, queue);
    void queue.then(() => {
      if (this.updateQueues.get(filePath) === queue) {
        this.updateQueues.delete(filePath);
      }
    });

    return update;
  }
}

export const userSettingsManager = new UserSettingsManager();
