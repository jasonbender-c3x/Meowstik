import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { getCsrfProtection } from "../googleAuth";
import { getMcpInspectorClient, listMcpServers } from "../services/mcp-client";

const router = Router();

router.use((req, res, next) => {
  const authStatus = (req as any).authStatus;
  if (!authStatus?.isAuthenticated || !authStatus.userId || !req.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  if ((req.user as { role?: string }).role !== "admin") {
    return res.status(403).json({ error: "Administrator access required" });
  }
  res.set("Cache-Control", "no-store");
  next();
});
router.use(getCsrfProtection() as any);
const csrfErrorHandler: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(403).json({ error: "Could not verify this request" });
};
router.use(csrfErrorHandler);

router.get("/servers", (_req, res) => {
  try {
    res.json({ servers: listMcpServers() });
  } catch {
    res.status(500).json({ error: "Could not read the MCP registry" });
  }
});

router.get("/csrf-token", (req, res) => {
  res.json({ csrfToken: req.csrfToken() });
});

const listSchema = z.object({ cursor: z.string().min(1).max(2048).optional() }).strict();
const callSchema = z.object({
  name: z.string().min(1).max(256),
  arguments: z.record(z.unknown()),
}).strict();

router.post("/servers/:id/:operation", async (req, res) => {
  const { id, operation } = req.params;
  if (operation !== "tools" && operation !== "call") {
    return res.status(404).json({ error: "Unknown operation" });
  }
  const parsed = operation === "tools" ? listSchema.safeParse(req.body) : callSchema.safeParse(req.body);
  if (!parsed.success || JSON.stringify(req.body).length > 128_000) {
    return res.status(400).json({ error: "Invalid MCP request" });
  }
  try {
    const client = getMcpInspectorClient(id);
    if (!client) return res.status(404).json({ error: "MCP server unavailable or not registered" });
    const result = operation === "tools"
      ? await client.listTools((parsed.data as z.infer<typeof listSchema>).cursor)
      : await client.callTool(
        (parsed.data as z.infer<typeof callSchema>).name,
        (parsed.data as z.infer<typeof callSchema>).arguments,
      );
    return res.json({ result });
  } catch {
    return res.status(502).json({ error: "MCP request failed. Check the server configuration and try again." });
  }
});

export default router;
