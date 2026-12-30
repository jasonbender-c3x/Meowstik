
import { Router } from "express";
import crypto from "crypto";
import * as geminiLive from "../integrations/gemini-live";
import { nativeBrowserSessionService } from "../services/native-browser-session";

const router = Router();

router.post("/session", async (req, res) => {
  try {
    const { voiceName, systemInstruction } = req.body;

    const ownerId = (req as any).authStatus?.userId || (req.user as any)?.id;
    if (!ownerId) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    const sessionId = `live_${crypto.randomUUID()}`;
    const browserSessionId = `browser_${crypto.randomUUID()}`;
    try {
      await nativeBrowserSessionService.createSession(browserSessionId, ownerId);
    } catch (error) {
      return res.status(503).json({
        success: false,
        error: error instanceof Error
          ? `Unable to launch the native headed browser: ${error.message}`
          : "Unable to launch the native headed browser",
      });
    }

    const result = await geminiLive.createLiveSession(sessionId, {
      voiceName,
      systemInstruction,
      enableServerTools: req.isAuthenticated?.() === true,
      // Meowstik exposes computer control as ordinary function declarations,
      // which the native-audio model supports even without Google's built-in
      // Computer Use capability.
      enableComputerUse: true,
      ownerId,
      nativeBrowserSessionId: browserSessionId,
    });

    if (!result.success) {
      await nativeBrowserSessionService.closeSession(browserSessionId, ownerId);
    }
    res.json({ ...result, sessionId, browserSessionId });
  } catch (error) {
    console.error("[Live] Error creating session:", error);
    res.status(500).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to create live session",
    });
  }
});

router.delete("/session/:sessionId", async (req, res) => {
  try {
    const { sessionId } = req.params;

    const ownerId = (req as any).authStatus?.userId || (req.user as any)?.id;
    if (!ownerId || geminiLive.getLiveSessionOwner(sessionId) !== ownerId) {
      return res.status(404).json({ success: false, error: "Live session not found" });
    }
    const browserSessionId = geminiLive.getLiveSessionBrowserSessionId(sessionId);
    const result = await geminiLive.closeLiveSession(sessionId);
    if (browserSessionId) {
      await nativeBrowserSessionService.closeSession(browserSessionId, ownerId);
    }

    res.json(result);
  } catch (error) {
    console.error("[Live] Error closing session:", error);
    res.status(500).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to close live session",
    });
  }
});

router.get("/voices", async (_req, res) => {
  try {
    res.json({ voices: geminiLive.AVAILABLE_VOICES });
  } catch (error) {
    console.error("[Live] Error getting voices:", error);
    res.status(500).json({ error: "Failed to get available voices" });
  }
});

export default router;



