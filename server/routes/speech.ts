
import { Router } from "express";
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

router.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const { speechService } = await import("../services/speech");
    res.json(speechService.getServiceStatus());
  })
);

router.post(
  "/transcribe",
  asyncHandler(async (req, res) => {
    const { speechService } = await import("../services/speech");
    const { audioBase64, mimeType, language } = req.body;
    if (!audioBase64 || !mimeType) {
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
  const { text, speakers, voice, model } = req.body;
  
  if (!text) {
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
  
  // Google Chirp 3 HD is the sole supported TTS provider.
  const { generateMultiSpeakerAudio } = await import("../integrations/expressive-tts");
  const result = await generateMultiSpeakerAudio({
    text,
    speakers: speakersList,
    model: model || "flash"
  });
  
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



