import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { getCsrfProtection } from "../googleAuth";
import { createGoogleGenAI } from "../services/google-genai";

const router = Router();

const turnSchema = z.object({
  topic: z.string().trim().min(1).max(2000),
  agent: z.object({
    name: z.string().trim().min(1).max(80),
    systemPrompt: z.string().trim().min(1).max(4000),
    temperature: z.number().min(0).max(2),
  }),
  transcript: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    text: z.string().min(1).max(4000),
  })).max(9),
});

router.use((req, res, next) => {
  if (!(req as any).authStatus?.isAuthenticated || !(req as any).authStatus?.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  next();
});
router.use(getCsrfProtection() as any);

router.get("/csrf-token", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ csrfToken: (req as any).csrfToken() });
});

router.post("/turn", rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many experiment requests" },
}), async (req, res) => {
  const parsed = turnSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid experiment turn" });

  const { topic, agent, transcript } = parsed.data;
  try {
    const result = await createGoogleGenAI().models.generateContent({
      model: "gemini-3.1-pro-preview",
      config: {
        systemInstruction: agent.systemPrompt,
        temperature: agent.temperature,
        maxOutputTokens: 1024,
      },
      contents: `You are ${agent.name}. Respond to the topic and conversation below with your next turn only.\n\n${JSON.stringify({ topic, transcript })}`,
    });
    const text = result.text?.trim();
    if (!text) return res.status(502).json({ error: "The model returned no text" });
    return res.json({ text: text.slice(0, 4000) });
  } catch {
    return res.status(502).json({ error: "Experiment generation failed" });
  }
});

router.use((err: Error & { code?: string }, _req: any, res: any, next: any) => {
  if (err.code === "EBADCSRFTOKEN") return res.status(403).json({ error: "Invalid CSRF token" });
  next(err);
});

export default router;
