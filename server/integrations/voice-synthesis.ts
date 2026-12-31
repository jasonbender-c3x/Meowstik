import { VoiceStyle } from "../../shared/voice-styles";
import type { ParsedSpeech } from "../services/style-parser";
import { generateSingleSpeakerAudio, type TTSResponse } from "./expressive-tts";

export type TTSProvider = "google" | "elevenlabs";

export function selectTTSProvider(requested: unknown, authenticated: boolean): TTSProvider {
  const provider = requested ?? process.env.TTS_PROVIDER ?? "google";
  if (provider !== "google" && provider !== "elevenlabs") {
    throw new Error("Unsupported TTS provider");
  }
  if (provider === "elevenlabs" && !authenticated) {
    throw new Error("Authentication required for ElevenLabs");
  }
  return provider;
}

function elevenLabsVoice(style: VoiceStyle, voice?: string): string | undefined {
  let persona: "WARM" | "PROFESSIONAL" | "COMEDIC" | undefined;
  if (voice && voice !== "Kore") {
    if (voice === "Puck" || voice === "Fenrir") persona = "COMEDIC";
    else if (voice === "Charon" || voice === "Orus") persona = "PROFESSIONAL";
    else persona = "WARM";
  } else if ([VoiceStyle.Warm, VoiceStyle.Empathetic, VoiceStyle.Calm].includes(style)) {
    persona = "WARM";
  } else if ([VoiceStyle.Professional, VoiceStyle.Serious, VoiceStyle.News].includes(style)) {
    persona = "PROFESSIONAL";
  } else if ([VoiceStyle.Cheerful, VoiceStyle.Excited, VoiceStyle.Dramatic, VoiceStyle.Triumphant].includes(style)) {
    persona = "COMEDIC";
  }
  return (persona && process.env[`ELEVENLABS_VOICE_${persona}`]) || process.env.ELEVENLABS_VOICE_DEFAULT;
}

export async function synthesizeSpeech(
  speech: ParsedSpeech,
  voice: string | undefined,
  provider: TTSProvider,
): Promise<TTSResponse> {
  if (provider === "google") return generateSingleSpeakerAudio(speech, voice);

  const key = process.env.ELEVENLABS_API_KEY;
  const voiceId = elevenLabsVoice(speech.style, voice);
  if (!key || !voiceId) {
    return { success: false, error: "ElevenLabs API key and default voice must be configured" };
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(voiceId)) {
    return { success: false, error: "Invalid ElevenLabs voice configuration" };
  }
  if (!speech.cleanText.trim() || speech.cleanText.length > 4000) {
    return { success: false, error: "ElevenLabs text must contain 1 to 4000 characters" };
  }

  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: speech.cleanText, model_id: "eleven_multilingual_v2" }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) return { success: false, error: `ElevenLabs request failed (${response.status})` };
    const audio = Buffer.from(await response.arrayBuffer());
    if (!audio.length) return { success: false, error: "ElevenLabs returned no audio" };
    return { success: true, audioBase64: audio.toString("base64"), mimeType: "audio/mpeg", duration: Math.ceil(speech.cleanText.length / 15) };
  } catch {
    return { success: false, error: "ElevenLabs request failed" };
  }
}
