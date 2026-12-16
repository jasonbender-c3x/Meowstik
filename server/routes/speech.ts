
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler, badRequest } from "./middleware";

const router = Router();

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
  
  // TTS provider is always Google Chirp 3 HD (server/integrations/expressive-tts).
  // ElevenLabs was removed wholesale; there is no provider switch anymore.
  // A `provider` field in the request body, if sent by older clients, is ignored.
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

router.get(
  "/voices",
  asyncHandler(async (_req, res) => {
    // Google Chirp 3 HD is the only voice set (see expressive-tts.ts).
    const { getAvailableVoices } = await import("../integrations/expressive-tts");
    const voices = getAvailableVoices();

    res.json({ voices, provider: "google" });
  })
);

export default router;



