
import { Router } from "express";
import * as fs from "fs";
import * as path from "path";
import { isHomeDevMode } from "../homeDevAuth";
import { MAX_CACHE_TTL_MS } from "@shared/cache-ttl";

const router = Router();

let uiRevision = 0;
const BUILD_REVISION = process.env.REPL_SLUG ? Date.now().toString(36).slice(-4) : "dev";

const connectorCache = new Map<string, { result: { connected: boolean; error?: string }; timestamp: number }>();
// Keep connector health results fresh; get approval before increasing cache TTLs beyond 3 minutes.
const CONNECTOR_CACHE_TTL = MAX_CACHE_TTL_MS;

async function checkConnectorHealth(connectorName: string): Promise<{
  connected: boolean;
  error?: string;
}> {
  const cached = connectorCache.get(connectorName);
  if (cached && Date.now() - cached.timestamp < CONNECTOR_CACHE_TTL) {
    return cached.result;
  }

  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY 
    ? 'repl ' + process.env.REPL_IDENTITY 
    : process.env.WEB_REPL_RENEWAL 
    ? 'depl ' + process.env.WEB_REPL_RENEWAL 
    : null;

  if (!hostname || !xReplitToken) {
    const result = { connected: false, error: "Connector environment not configured" };
    connectorCache.set(connectorName, { result, timestamp: Date.now() });
    return result;
  }

  try {
    const response = await fetch(
      `https://${hostname}/api/v2/connection?include_secrets=false&connector_names=${connectorName}`,
      {
        headers: {
          'Accept': 'application/json',
          'X_REPLIT_TOKEN': xReplitToken
        }
      }
    );
    
    const data = await response.json();
    const connection = data.items?.[0];
    
    if (connection && connection.settings) {
      const result = { connected: true };
      connectorCache.set(connectorName, { result, timestamp: Date.now() });
      return result;
    }
    
    const result = { connected: false, error: "Not authorized" };
    connectorCache.set(connectorName, { result, timestamp: Date.now() });
    return result;
  } catch (error) {
    const result = { 
      connected: false, 
      error: error instanceof Error ? error.message : "Connection check failed" 
    };
    connectorCache.set(connectorName, { result, timestamp: Date.now() });
    return result;
  }
}

router.get("/", async (req, res) => {
  uiRevision++;
  
  const isProduction = process.env.NODE_ENV === "production";
  const isDeployed = !!process.env.WEB_REPL_RENEWAL;
  const homeDevMode = isHomeDevMode();
  
  const [googleHealth, githubHealth] = await Promise.all([
    checkConnectorHealth("google-drive"),
    checkConnectorHealth("github")
  ]);

  let errorCount = 0;
  try {
    const { llmErrorBuffer } = await import("../services/llm-error-buffer");
    errorCount = llmErrorBuffer.getCount();
  } catch {}

  res.json({
    liveMode: isDeployed || isProduction,
    buildRevision: BUILD_REVISION,
    uiRevision,
    revision: `${BUILD_REVISION}.${uiRevision}`,
    environment: isDeployed ? "production" : "development",
    homeDevMode,
    connectors: {
      google: googleHealth,
      github: githubHealth
    },
    errorCount,
    timestamp: new Date().toISOString()
  });
});

router.get("/connectors", async (req, res) => {
  const connectors = ["google-drive", "google-mail", "google-calendar", "github"];
  
  const results = await Promise.all(
    connectors.map(async (name) => ({
      name,
      ...await checkConnectorHealth(name)
    }))
  );

  res.json({
    connectors: results,
    timestamp: new Date().toISOString()
  });
});

router.get("/connectors/:name/authorize-url", async (req, res) => {
  const { name } = req.params;
  
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  if (!hostname) {
    return res.status(500).json({ error: "Connectors not configured" });
  }

  const replSlug = process.env.REPL_SLUG || "meowstic-chat";
  const replOwner = process.env.REPL_OWNER || "user";
  
  res.json({
    authorizeUrl: `https://replit.com/@${replOwner}/${replSlug}?connector=${name}`,
    connectorName: name
  });
});

export default router;



