import { Router } from "express";
import { asyncHandler } from "./middleware";
import { userSettingsManager, userSettingsPatchSchema } from "../services/user-settings-manager";

const router = Router();

router.use((req, res, next) => {
  const authStatus = (req as any).authStatus;
  if (!authStatus?.userId || authStatus.isGuest) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  next();
});

router.get("/", asyncHandler(async (req, res) => {
  const settings = await userSettingsManager.getSettingsSnapshot((req as any).authStatus.userId);
  res.json(settings);
}));

router.patch("/", asyncHandler(async (req, res) => {
  const parsed = userSettingsPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.errors[0]?.message || "Invalid settings" });
  }

  const settings = await userSettingsManager.updateSettings((req as any).authStatus.userId, parsed.data);
  res.json({ settings });
}));

export default router;
