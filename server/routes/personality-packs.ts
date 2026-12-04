import { Router, type Request, type Response } from "express";
import {
  formatPersonalityPackContext,
  personalityPackSchema,
  personalityPacks,
  type PersonalityPack,
} from "@shared/personality-packs";
import { storage } from "../storage";
import { getCsrfProtection } from "../googleAuth";

const router = Router();
router.use(getCsrfProtection() as any);

async function installPack(userId: string, pack: PersonalityPack) {
  const agents = await storage.getUserAgents(userId);
  let agent = agents.find((candidate) => candidate.isDefault && candidate.isActive)
    ?? agents.find((candidate) => candidate.isActive);

  if (agent && !agent.isDefault) {
    await storage.setDefaultUserAgent(userId, agent.id);
  }

  if (!agent) {
    agent = await storage.createUserAgent({
      userId,
      name: `${pack.name} Agent`,
      displayName: pack.name,
      agentType: "assistant",
      isDefault: true,
      isActive: true,
    });
  }

  const tags = (agent.tags ?? []).filter((tag) => !tag.startsWith("personality-pack:"));
  tags.push(`personality-pack:${pack.id}`);

  const updatedAgent = await storage.updateUserAgent(agent.id, {
    personalityPrompt: pack.systemPrompt,
    systemPromptOverrides: formatPersonalityPackContext(pack),
    tags,
  });

  return updatedAgent;
}

function getUserId(req: Request, res: Response): string | undefined {
  const userId = (req as any).user?.id;
  if (!userId) {
    res.status(401).json({ error: "Not authenticated" });
    return undefined;
  }
  return userId;
}

router.get("/", (_req, res) => {
  res.json({ packs: personalityPacks });
});

router.get("/csrf-token", (req, res) => {
  res.json({ csrfToken: (req as any).csrfToken() });
});

router.post("/:id/install", async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;

  const pack = personalityPacks.find((candidate) => candidate.id === req.params.id);
  if (!pack) {
    return res.status(404).json({ error: "Personality pack not found" });
  }
  if (pack.priceUsd > 0) {
    return res.status(402).json({ error: "Paid pack checkout is not available yet" });
  }

  try {
    const agent = await installPack(userId, pack);
    return res.json({ agent, pack });
  } catch (error) {
    console.error("Error installing personality pack:", error);
    return res.status(500).json({ error: "Failed to install personality pack" });
  }
});

router.post("/install", async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;

  const result = personalityPackSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      error: "Invalid personality pack",
      details: result.error.flatten(),
    });
  }
  if (result.data.priceUsd > 0) {
    return res.status(402).json({ error: "Paid pack checkout is not available yet" });
  }

  try {
    const agent = await installPack(userId, result.data);
    return res.json({ agent, pack: result.data });
  } catch (error) {
    console.error("Error installing imported personality pack:", error);
    return res.status(500).json({ error: "Failed to install personality pack" });
  }
});

export default router;
