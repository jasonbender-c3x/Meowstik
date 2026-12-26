
import { Router } from "express";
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

router.get(
  "/voices",
  asyncHandler(async (_req, res) => {
    const { getAvailableVoices } = await import("../integrations/expressive-tts");
    const voices = getAvailableVoices();
    res.json({ voices, provider: "google" });
  })
);

export default router;



