import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { getCsrfProtection } from "../googleAuth";
import { thoughtItems, thoughtSources } from "@shared/schema";
import { classifyThoughts } from "../services/thought-classifier";

const router = Router();
router.use((req, res, next) => {
  const auth = (req as any).authStatus;
  if (!auth?.isAuthenticated || !auth.userId || auth.isGuest) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  next();
});
router.use(getCsrfProtection() as any);

router.get("/csrf-token", (req, res) => {
  res.json({ csrfToken: (req as any).csrfToken() });
});

router.get("/", async (req, res) => {
  try {
    const userId = (req as any).authStatus.userId;
    const items = await db.select({
      id: thoughtItems.id,
      content: thoughtItems.content,
      bucket: thoughtItems.bucket,
      sourceId: thoughtSources.id,
      sourceContent: thoughtSources.content,
      createdAt: thoughtItems.createdAt,
    }).from(thoughtItems)
      .innerJoin(thoughtSources, and(eq(thoughtItems.sourceId, thoughtSources.id), eq(thoughtSources.userId, userId)))
      .where(eq(thoughtItems.userId, userId))
      .orderBy(desc(thoughtItems.createdAt));
    res.json({ items });
  } catch {
    res.status(500).json({ error: "Could not load thoughts" });
  }
});

router.post("/", async (req, res) => {
  const input = z.object({ content: z.string().max(20000).refine((value) => value.trim().length > 0) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Enter a message of at most 20,000 characters" });
  const userId = (req as any).authStatus.userId;
  try {
    const existing = await db.selectDistinct({ bucket: thoughtItems.bucket }).from(thoughtItems).where(eq(thoughtItems.userId, userId));
    const items = await classifyThoughts(input.data.content, existing.map((item) => item.bucket));
    db.transaction((tx) => {
      const source = tx.insert(thoughtSources).values({ userId, content: input.data.content }).returning().get();
      tx.insert(thoughtItems).values(items.map((item) => ({ ...item, userId, sourceId: source.id }))).run();
    });
    res.status(201).json({ count: items.length });
  } catch {
    res.status(503).json({ error: "Could not organize thoughts. Your text remains in the form; please retry." });
  }
});

export default router;
