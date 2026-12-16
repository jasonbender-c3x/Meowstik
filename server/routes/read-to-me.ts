import { Router } from "express";
import rateLimit from "express-rate-limit";
import { asyncHandler, badRequest } from "./middleware";
import { extractReadableContent } from "../services/read-to-me";

const router = Router();

const extractionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  "/extract",
  extractionLimiter,
  asyncHandler(async (req, res) => {
    const url = req.body?.url;
    if (typeof url !== "string" || url.length > 2048) {
      throw badRequest("A URL no longer than 2048 characters is required.");
    }
    try {
      res.json(await extractReadableContent(url));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The article could not be extracted.";
      throw badRequest(message);
    }
  }),
);

export default router;
