
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import rateLimit from "express-rate-limit";
import { asyncHandler, badRequest } from "./middleware";
import { isAuthenticated } from "../googleAuth";
import { LocalTtsError, synthesizeLocalSpeech } from "../integrations/local-tts";

const router = Router();
const localTtsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many local TTS requests" },
});
const transcriptionLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many transcription requests" },
});

router.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const { speechService } = await import("../services/speech");
    res.json(speechService.getServiceStatus());
  })
);

router.post(
  "/transcribe",
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }),
  asyncHandler(async (req, res) => {
    const { speechService } = await import("../services/speech");
    const { audioBase64, mimeType, language } = req.body;
    if (typeof audioBase64 !== "string" || !audioBase64 ||
        typeof mimeType !== "string" || !mimeType ||
        (language !== undefined && (typeof language !== "string" || !/^[a-zA-Z0-9-]{1,35}$/.test(language)))) {
      throw badRequest("Valid audioBase64, mimeType, and optional language are required");
  isAuthenticated,
  transcriptionLimiter,
  asyncHandler(async (req, res) => {
    const { speechService } = await import("../services/speech");
    const { audioBase64, mimeType, language } = req.body ?? {};
    if (typeof audioBase64 !== "string" || !audioBase64
      || typeof mimeType !== "string" || !mimeType
      || (language !== undefined && typeof language !== "string")) {
      throw badRequest("audioBase64 and mimeType are required");
    }
    const result = await speechService.transcribe({
      audioBase64,
      mimeType,
      language,
    });
    res.json(result);
  })
);

const generateTTS = asyncHandler(async (req, res) => {
  const { text, speakers, voice, provider } = req.body;
  
  if (typeof text !== "string" || !text.trim()) {
    throw badRequest("text is required");
  }
  
  // Support both 'speakers' array and single 'voice' parameter
  let speakersList = speakers;
  if (!speakersList && voice) {
    speakersList = [{ voice }];
  }
  
  if (!speakersList || !Array.isArray(speakersList) || speakersList.length === 0) {
    // Default to default voice if neither speakers nor voice is provided
    speakersList = [{ voice: "Kore" }];
  }
  
  const { selectTTSProvider, synthesizeSpeech } = await import("../integrations/voice-synthesis");
  let selectedProvider;
  try {
    const authenticated = !!(req as any).authStatus?.isAuthenticated;
    selectedProvider = selectTTSProvider(provider ?? (authenticated ? undefined : "google"), authenticated);
  } catch (error) {
    res.status((req as any).authStatus?.isAuthenticated ? 400 : 401).json({ error: (error as Error).message });
    return;
  }
  const { parseVoiceStyle } = await import("../services/style-parser");
  const result = await synthesizeSpeech(parseVoiceStyle(text), speakersList[0]?.voice, selectedProvider);
  
  if (!result.success) {
    res.status(400).json({ error: result.error });
    return;
  }
  
  res.json(result);
});

router.post("/tts", generateTTS);
router.post("/generate", generateTTS);

router.post(
  "/local",
  isAuthenticated,
  localTtsLimiter,
  asyncHandler(async (req, res) => {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim()) {
      throw badRequest("text is required");
    }

    const controller = new AbortController();
    res.once("close", () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const audio = await synthesizeLocalSpeech(text, controller.signal);
      res.json({ audioBase64: audio.toString("base64"), mimeType: "audio/wav" });
    } catch (error) {
      if (error instanceof LocalTtsError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/voices",
  asyncHandler(async (_req, res) => {
    const { getAvailableVoices } = await import("../integrations/expressive-tts");
    const voices = getAvailableVoices();
    res.json({ voices, provider: "google" });
  })
);

export default router;



