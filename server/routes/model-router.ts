import { Router, type Request, type Response } from "express";
import {
  FALLBACK_PROVIDER_IDS,
  modelRouterConfigSchema,
  type FallbackProviderId,
} from "@shared/model-router";
import { modelRouterService } from "../services/model-router";

const router = Router();

/**
 * GET /api/model-router
 * Returns sanitized router configuration and provider availability (never raw keys).
 */
router.get("/", (_req: Request, res: Response) => {
  res.json({
    config: modelRouterService.getConfig(),
    providers: modelRouterService.listProviders(),
  });
});

/**
 * PUT /api/model-router
 * Persists user routing preferences to `.local/model-router.json`.
 */
router.put("/", (req: Request, res: Response) => {
  const parsed = modelRouterConfigSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid model router configuration",
      details: parsed.error.flatten(),
    });
    return;
  }

  const saved = modelRouterService.saveConfig(parsed.data);
  res.json({
    config: saved,
    providers: modelRouterService.listProviders(),
  });
});

/**
 * POST /api/model-router/classify
 * Dry-run local pre-flight classifier against a sample prompt.
 */
router.post("/classify", (req: Request, res: Response) => {
  const message = typeof req.body?.message === "string" ? req.body.message : "";
  const providerOverride =
    typeof req.body?.provider === "string" &&
    (FALLBACK_PROVIDER_IDS as readonly string[]).includes(req.body.provider)
      ? (req.body.provider as FallbackProviderId)
      : undefined;

  const decision = modelRouterService.classifyTurn(message, { providerOverride });
  res.json({
    classification: decision.classification,
    target: decision.target
      ? {
          providerId: decision.target.providerId,
          providerName: decision.target.providerName,
          baseUrl: decision.target.baseUrl,
          model: decision.target.model,
          configured: decision.target.configured,
          envKey: decision.target.envKey,
        }
      : null,
  });
});

export default router;
