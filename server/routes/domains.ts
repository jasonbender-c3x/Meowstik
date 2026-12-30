import { Router } from "express";
import { z } from "zod";
import { searchDomain } from "../integrations/domain-search";
import { asyncHandler } from "./middleware";

const router = Router();
const searchSchema = z.object({
  domain: z.string().trim().min(1).max(253),
});

router.use((req, res, next) => {
  const authStatus = (req as typeof req & { authStatus?: { userId?: string; isGuest?: boolean } }).authStatus;
  if (!authStatus?.userId || authStatus.isGuest) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  next();
});

router.post(
  "/search",
  asyncHandler(async (req, res) => {
    const parsed = searchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Enter a valid domain name." });
    }

    try {
      res.json(await searchDomain(parsed.data.domain));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Domain search failed";
      res.status(400).json({ error: message });
    }
  }),
);

export default router;
