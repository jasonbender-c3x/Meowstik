import { z } from "zod";

export const userSettingsSchema = z.object({
  model: z.enum(["pro", "flash"]),
  theme: z.enum(["system", "light", "dark"]),
  voiceEnabled: z.boolean(),
  ttsMode: z.enum(["api", "browser"]),
  ttsVoice: z.enum(["Kore", "Puck", "Charon", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr"]),
  ttsSpeed: z.number().finite().min(0.5).max(2),
  ttsPitch: z.number().finite().min(0.5).max(2),
  notifications: z.boolean(),
  saveHistory: z.boolean(),
  streamResponses: z.boolean(),
  knowledgeConversationTurns: z.number().int().min(1).max(200),
  knowledgeAutoIngest: z.boolean(),
}).strict();

export const userSettingsPatchSchema = userSettingsSchema.partial().strict().refine(
  (patch) => Object.keys(patch).length > 0,
  "At least one setting must be provided"
);

export type UserSettings = z.infer<typeof userSettingsSchema>;
export type UserSettingsPatch = z.infer<typeof userSettingsPatchSchema>;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  model: "pro",
  theme: "system",
  voiceEnabled: true,
  ttsMode: "api",
  ttsVoice: "Kore",
  ttsSpeed: 1,
  ttsPitch: 1,
  notifications: true,
  saveHistory: true,
  streamResponses: true,
  knowledgeConversationTurns: 50,
  knowledgeAutoIngest: false,
};
