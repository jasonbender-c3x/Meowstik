import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "./middleware";
import { snapshotManager } from "../services/snapshot-manager";

const router = Router();

const snapshotComponentSchema = z.enum([
  "database",
  "environment",
  "runtime",
  "publishing",
  "networking",
  "trackedRepositories",
  "code",
]);

const createSnapshotSchema = z.object({
  name: z.string().trim().max(120, "Snapshot name is too long").optional().nullable(),
  description: z.string().trim().max(400, "Snapshot description is too long").optional().nullable(),
  components: z.array(snapshotComponentSchema).min(1, "Select at least one component"),
});

const restoreSnapshotSchema = z.object({
  components: z.array(snapshotComponentSchema).min(1, "Select at least one component"),
  confirm: z.boolean(),
});

function requireAuthenticated(req: any, res: any): boolean {
  if (!req.authStatus?.userId || req.authStatus?.isGuest) {
    res.status(401).json({ error: "Not authenticated" });
    return false;
  }
  return true;
}

function respondSnapshotError(res: any, error: unknown): void {
  const message = error instanceof Error ? error.message : "Snapshot action failed";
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
      const overview = await snapshotManager.getOverview();
      res.json(overview);
    } catch (error) {
      respondSnapshotError(res, error);
    }
  })
);

router.post(
  "/snapshots",
  asyncHandler(async (req, res) => {
    const parsed = createSnapshotSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Invalid snapshot request" });
    }

    try {
      const overview = await snapshotManager.createSnapshot(parsed.data);
      res.status(201).json(overview);
    } catch (error) {
      respondSnapshotError(res, error);
    }
  })
);

router.post(
  "/snapshots/:id/restore",
  asyncHandler(async (req, res) => {
    const parsed = restoreSnapshotSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Invalid restore request" });
    }

    try {
      const result = await snapshotManager.restoreSnapshot(req.params.id, parsed.data);
      res.json(result);
    } catch (error) {
      respondSnapshotError(res, error);
    }
  })
);

export default router;
