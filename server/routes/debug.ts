import type { Express } from "express";
import { storage } from "../storage";
import { createGoogleGenAI, isVertexAIConfigured } from "../services/google-genai";

export function registerClientErrorRoute(app: Express): void {
  app.post("/api/debug/client-errors", async (req, res) => {
    try {
      const { logLLMError } = await import("../services/llm-error-buffer");
      const errors = Array.isArray(req.body?.errors) ? req.body.errors.slice(0, 20) : [];

      for (const clientError of errors) {
        if (!clientError || typeof clientError.message !== "string") continue;
        logLLMError("other", "client-runtime", clientError.message, {
          source: typeof clientError.source === "string" ? clientError.source.slice(0, 200) : undefined,
          url: typeof clientError.url === "string" ? clientError.url.slice(0, 500) : undefined,
          clientTimestamp: typeof clientError.timestamp === "string" ? clientError.timestamp : undefined,
        }, {
          prompt: typeof clientError.stack === "string" ? clientError.stack.slice(0, 1000) : undefined,
        });
      }

      res.json({ accepted: errors.length });
    } catch (error) {
      console.error("Error recording client errors:", error);
      res.status(500).json({ error: "Failed to record client errors" });
    }
  });


}

export function registerDebugRoutes(app: Express): void {
  // ═════════════════════════════════════════════════════════════════════════
  // DEBUG ENDPOINTS
  // ═════════════════════════════════════════════════════════════════════════

  app.get("/api/debug/logs", async (_req, res) => {
    try {
      const { logBuffer } = await import("../services/log-buffer");
      const logs = logBuffer.getLogs(50);
      res.json(logs);
    } catch (error) {
      console.error("Error fetching logs:", error);
      res.status(500).json({ error: "Failed to fetch logs" });
    }
  });

  app.get("/api/debug/database", async (_req, res) => {
    try {
      const tables = await storage.getDebugDatabaseInfo();
      res.json(tables);
    } catch (error) {
      console.error("Error fetching database info:", error);
      res.status(500).json({ error: "Failed to fetch database info" });
    }
  });

  app.get("/api/debug/database/:tableName", async (req, res) => {
    try {
      const { tableName } = req.params;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;
      const data = await storage.getTableData(tableName, limit, offset);
      res.json(data);
    } catch (error) {
      console.error("Error fetching table data:", error);
      res.status(500).json({ error: "Failed to fetch table data" });
    }
  });

  app.put("/api/debug/database/:tableName/:recordId", async (req, res) => {
    try {
      const { tableName, recordId } = req.params;
      const success = await storage.updateTableRecord(
        tableName,
        recordId,
        req.body,
      );
      if (!success) {
        return res.status(404).json({ error: "Table not found" });
      }
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating record:", error);
      res.status(500).json({ error: "Failed to update record" });
    }
  });

  app.delete("/api/debug/database/:tableName/:recordId", async (req, res) => {
    try {
      const { tableName, recordId } = req.params;
      const success = await storage.deleteTableRecord(tableName, recordId);
      if (!success) {
        return res.status(404).json({ error: "Table not found" });
      }
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting record:", error);
      res.status(500).json({ error: "Failed to delete record" });
    }
  });

  // ═════════════════════════════════════════════════════════════════════════
  // LLM DEBUG ENDPOINTS
  // IMPORTANT: Specific routes (/persistent, /stats) MUST come before /:id
  // ═════════════════════════════════════════════════════════════════════════

  // LLM Debug endpoints - view prompts and responses (in-memory buffer)
  app.get("/api/debug/llm", async (req, res) => {
    try {
      const { llmDebugBuffer } = await import("../services/llm-debug-buffer");
      const limit = parseInt(req.query.limit as string) || 20;
      const interactions = llmDebugBuffer.getAll(limit);
      res.json(interactions);
    } catch (error) {
      console.error("Error fetching LLM debug data:", error);
      res.status(500).json({ error: "Failed to fetch LLM debug data" });
    }
  });

  /**
   * GET /api/debug/llm/persistent
   * Get persistent LLM interactions from database (paginated)
   * MUST be defined before /api/debug/llm/:id to avoid route conflict
   */
  app.get("/api/debug/llm/persistent", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const userId = req.query.userId as string | undefined;
      
      const interactions = await storage.getRecentLlmInteractions(
        limit,
        userId === 'null' ? null : userId
      );
      res.json(interactions);
    } catch (error) {
      console.error("Error fetching persistent LLM interactions:", error);
      res.status(500).json({ error: "Failed to fetch persistent LLM interactions" });
    }
  });

  /**
   * GET /api/debug/llm/stats
   * Get statistics about LLM interactions
   */
  app.get("/api/debug/llm/stats", async (req, res) => {
    const authStatus = (req as any).authStatus;
    if (!authStatus?.isAuthenticated || !authStatus.userId) {
      return res.status(401).json({ error: "Authentication required" });
    }
    if ((req.user as { role?: string } | undefined)?.role !== "admin") {
      return res.status(403).json({ error: "Administrator access required" });
    }

    try {
      const stats = await storage.getLlmInteractionStats();
      res.json(stats);
    } catch (error) {
      console.error("Error fetching LLM interaction stats:", error);
      res.status(500).json({ error: "Failed to fetch LLM interaction statistics" });
    }
  });

  // Parameterized route MUST come after specific routes
  app.get("/api/debug/llm/:id", async (req, res) => {
    try {
      const { llmDebugBuffer } = await import("../services/llm-debug-buffer");
      const interaction = llmDebugBuffer.getById(req.params.id);
      if (!interaction) {
        return res.status(404).json({ error: "Interaction not found" });
      }
      res.json(interaction);
    } catch (error) {
      console.error("Error fetching LLM interaction:", error);
      res.status(500).json({ error: "Failed to fetch LLM interaction" });
    }
  });

  app.delete("/api/debug/llm", async (_req, res) => {
    try {
      const { llmDebugBuffer } = await import("../services/llm-debug-buffer");
      llmDebugBuffer.clear();
      res.json({ success: true });
    } catch (error) {
      console.error("Error clearing LLM debug data:", error);
      res.status(500).json({ error: "Failed to clear LLM debug data" });
    }
  });

  // ═════════════════════════════════════════════════════════════════════════
  // LLM INTERACTION PERSISTENCE ENDPOINTS (more specific routes)
  // Query persistent LLM interaction data from database
  // ═════════════════════════════════════════════════════════════════════════

  /**
   * GET /api/debug/llm/persistent/:id
   * Get a single persistent LLM interaction by ID
   */
  app.get("/api/debug/llm/persistent/:id", async (req, res) => {
    try {
      const interaction = await storage.getLlmInteractionById(req.params.id);
      if (!interaction) {
        return res.status(404).json({ error: "Interaction not found" });
      }
      res.json(interaction);
    } catch (error) {
      console.error("Error fetching persistent LLM interaction:", error);
      res.status(500).json({ error: "Failed to fetch persistent LLM interaction" });
    }
  });

  /**
   * GET /api/debug/llm/persistent/chat/:chatId
   * Get all LLM interactions for a specific chat
   */
  app.get("/api/debug/llm/persistent/chat/:chatId", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const interactions = await storage.getLlmInteractionsByChat(
        req.params.chatId,
        limit
      );
      res.json(interactions);
    } catch (error) {
      console.error("Error fetching chat LLM interactions:", error);
      res.status(500).json({ error: "Failed to fetch chat LLM interactions" });
    }
  });



  /**
   * DELETE /api/debug/llm/persistent/cleanup
   * Clean up old LLM interactions (retention policy)
   */
  app.delete("/api/debug/llm/persistent/cleanup", async (req, res) => {
    try {
      const daysOld = parseInt(req.query.daysOld as string) || 30;
      const deletedCount = await storage.deleteOldLlmInteractions(daysOld);
      res.json({ success: true, deletedCount });
    } catch (error) {
      console.error("Error cleaning up old LLM interactions:", error);
      res.status(500).json({ error: "Failed to cleanup old LLM interactions" });
    }
  });

  // ═════════════════════════════════════════════════════════════════════════
  // IO LOG FILE ENDPOINTS - Direct access to input/output logs
  // ═════════════════════════════════════════════════════════════════════════

  /**
   * GET /api/debug/io-logs
   * List all IO log files (inputs and outputs)
   */
  app.get("/api/debug/io-logs", async (_req, res) => {
    try {
      const { ioLogger } = await import("../services/io-logger");
      const logs = ioLogger.listLogs();
      res.json(logs);
    } catch (error) {
      console.error("Error listing IO logs:", error);
      res.status(500).json({ error: "Failed to list IO logs" });
    }
  });

  /**
   * GET /api/debug/io-logs/:filename
   * Get the content of a specific IO log file
   */
  app.get("/api/debug/io-logs/:filename", async (req, res) => {
    try {
      const { ioLogger } = await import("../services/io-logger");
      const { filename } = req.params;
      
      // Security: Only allow files that start with 'input-' or 'output-'
      if (!filename.startsWith('input-') && !filename.startsWith('output-')) {
        return res.status(400).json({ error: "Invalid log file name" });
      }
      
      const content = ioLogger.getLog(filename);
      if (!content) {
        return res.status(404).json({ error: "Log file not found" });
      }
      
      // Return as markdown
      res.setHeader('Content-Type', 'text/markdown');
      res.send(content);
    } catch (error) {
      console.error("Error fetching IO log:", error);
      res.status(500).json({ error: "Failed to fetch IO log" });
    }
  });

  /**
   * DELETE /api/debug/io-logs/cleanup
   * Clean up old IO log files (keep last N)
   */
  app.delete("/api/debug/io-logs/cleanup", async (req, res) => {
    try {
      const { ioLogger } = await import("../services/io-logger");
      const keepLast = parseInt(req.query.keepLast as string) || 50;
      ioLogger.cleanup(keepLast);
      res.json({ success: true, message: `Cleaned up old logs, kept last ${keepLast}` });
    } catch (error) {
      console.error("Error cleaning up IO logs:", error);
      res.status(500).json({ error: "Failed to cleanup IO logs" });
    }
  });

  /**
   * GET /api/debug/system-prompt-breakdown
   * Get detailed breakdown of system prompt components
   */
  app.get("/api/debug/system-prompt-breakdown", async (_req, res) => {
    try {
      const { promptComposer } = await import("../services/prompt-composer");
      const breakdown = promptComposer.getSystemPromptBreakdown();
      res.json(breakdown);
    } catch (error) {
      console.error("Error getting system prompt breakdown:", error);
      res.status(500).json({ error: "Failed to get system prompt breakdown" });
    }
  });



  // ═════════════════════════════════════════════════════════════════════════
  // LLM TOKEN USAGE ENDPOINTS
  // ═════════════════════════════════════════════════════════════════════════

  /**
   * GET /api/llm/usage
   * Get LLM token usage statistics
   */
  app.get("/api/llm/usage", async (_req, res) => {
    try {
      const stats = await storage.getLlmUsageStats();
      res.json(stats);
    } catch (error) {
      console.error("Error fetching LLM usage stats:", error);
      res.status(500).json({ error: "Failed to fetch LLM usage statistics" });
    }
  });

  /**
   * GET /api/llm/usage/recent
   * Get recent LLM usage records
   */
  app.get("/api/llm/usage/recent", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const usage = await storage.getRecentLlmUsage(limit);
      res.json(usage);
    } catch (error) {
      console.error("Error fetching recent LLM usage:", error);
      res.status(500).json({ error: "Failed to fetch recent LLM usage" });
    }
  });

  /**
   * GET /api/llm/usage/chat/:chatId
   * Get LLM usage for a specific chat
   */
  app.get("/api/llm/usage/chat/:chatId", async (req, res) => {
    try {
      const usage = await storage.getLlmUsageByChat(req.params.chatId);
      res.json(usage);
    } catch (error) {
      console.error("Error fetching chat LLM usage:", error);
      res.status(500).json({ error: "Failed to fetch chat LLM usage" });
    }
  });

  // LLM Error Log endpoints
  app.get("/api/debug/errors", async (req, res) => {
    try {
      const { llmErrorBuffer } = await import("../services/llm-error-buffer");
      const limit = parseInt(req.query.limit as string) || 50;
      const service = req.query.service as string | undefined;

      if (service) {
        const errors = llmErrorBuffer.getByService(service as any, limit);
        res.json(errors);
      } else {
        const errors = llmErrorBuffer.getAll(limit);
        res.json(errors);
      }
    } catch (error) {
      console.error("Error fetching LLM errors:", error);
      res.status(500).json({ error: "Failed to fetch LLM errors" });
    }
  });

  app.get("/api/debug/errors/summary", async (_req, res) => {
    try {
      const { llmErrorBuffer } = await import("../services/llm-error-buffer");
      const summary = llmErrorBuffer.getSummaryForAnalysis();
      res.json({ summary, count: llmErrorBuffer.getCount() });
    } catch (error) {
      console.error("Error fetching error summary:", error);
      res.status(500).json({ error: "Failed to fetch error summary" });
    }
  });

  app.post("/api/debug/errors/analyze", async (_req, res) => {
    try {
      const { llmErrorBuffer } = await import("../services/llm-error-buffer");
      const summary = llmErrorBuffer.getSummaryForAnalysis();

      if (llmErrorBuffer.getCount() === 0) {
        return res.json({
          analysis: "No errors to analyze. The error log is empty.",
          errorCount: 0,
        });
      }

      if (!isVertexAIConfigured()) {
        return res.status(500).json({ error: "Vertex AI is not configured" });
      }

      const genAI = createGoogleGenAI();

      const response = await genAI.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `You are a debugging assistant. Analyze these LLM-related errors and provide:
1. A summary of the most common issues
2. Potential root causes
3. Suggested fixes or workarounds
4. Priority ranking (which errors to fix first)

Be concise but thorough. Format your response in markdown.

${summary}`,
              },
            ],
          },
        ],
      });

      const analysis = response.text || "Unable to generate analysis";

      res.json({
        analysis,
        errorCount: llmErrorBuffer.getCount(),
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error analyzing errors:", error);
      res.status(500).json({ error: "Failed to analyze errors" });
    }
  });

  app.delete("/api/debug/errors", async (_req, res) => {
    try {
      const { llmErrorBuffer } = await import("../services/llm-error-buffer");
      llmErrorBuffer.clear();
      res.json({ success: true });
    } catch (error) {
      console.error("Error clearing LLM errors:", error);
      res.status(500).json({ error: "Failed to clear LLM errors" });
    }
  });


}
