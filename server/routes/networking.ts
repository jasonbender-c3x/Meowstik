import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "./middleware";
import { networkingManager } from "../services/networking-manager";

const router = Router();

const startSchema = z.object({
  backendId: z.enum(["cloudflared", "ngrok"]),
  targetKind: z.enum(["server", "service"]),
  targetId: z.string().trim().min(1).optional(),
});

function requireAuthenticated(req: any, res: any): boolean {
  if (!req.authStatus?.userId || req.authStatus?.isGuest) {
    res.status(401).json({ error: "Not authenticated" });
    return false;
  }
  return true;
}

function respondNetworkingError(res: any, error: unknown): void {
  const message = error instanceof Error ? error.message : "Networking action failed";
  res.status(400).json({ error: message });
}

router.use((req, res, next) => {
  if (!requireAuthenticated(req, res)) {
    return;
  }
  next();
});

router.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    try {
      const overview = await networkingManager.getOverview();
      res.json(overview);
    } catch (error) {
      respondNetworkingError(res, error);
    }
  })
);

router.post(
  "/sessions/start",
  asyncHandler(async (req, res) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Invalid networking session request" });
    }

    try {
      const session = await networkingManager.startSession(parsed.data);
      res.status(201).json(session);
    } catch (error) {
      respondNetworkingError(res, error);
    }
  })
);

router.post(
  "/sessions/:id/stop",
  asyncHandler(async (req, res) => {
    try {
      const session = await networkingManager.stopSession(req.params.id);
      res.json(session);
    } catch (error) {
      respondNetworkingError(res, error);
    }
  })
);

router.post(
  "/sessions/:id/restart",
  asyncHandler(async (req, res) => {
    try {
      const session = await networkingManager.restartSession(req.params.id);
      res.json(session);
    } catch (error) {
      respondNetworkingError(res, error);
    }
  })
);

export default router;
