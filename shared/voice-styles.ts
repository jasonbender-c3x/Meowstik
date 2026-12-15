/**
 * Expressive Voice Style Definitions
 * Maps abstract styles to concrete parameters for the TTS provider.
 *
 * The voice is Google Chirp 3 HD (see server/integrations/expressive-tts.ts).
 * There is no other TTS provider: ElevenLabs was removed wholesale.
 */

export enum VoiceStyle {
  Neutral = "neutral",
  Cheerful = "cheerful",
  Serious = "serious",
  Excited = "excited",
  Calm = "calm",
  Dramatic = "dramatic",
  Whisper = "whisper",
  News = "news",
  Warm = "warm",
  Professional = "professional",
  Triumphant = "triumphant",
  Empathetic = "empathetic",
  Uncertain = "uncertain",
  Relieved = "relieved"
}

// SSML parameters for Google Cloud TTS
export interface GoogleStyleParams {
  rate?: string;  // e.g. "1.1" or "1.05"
  pitch?: string; // e.g. "+2st"
  volume?: string; // e.g. "loud" or "-2dB"
  emphasis?: "strong" | "moderate" | "reduced" | "none";
}

// Mapping configuration: one entry per style, Google Cloud TTS only.
// NOTE: Chirp 3 HD voices do not support SSML prosody, so these parameters
// only apply to non-Chirp voices; see buildSSML in expressive-tts.ts.
export const VOICE_STYLE_MAPPING: Record<VoiceStyle, {
  google: GoogleStyleParams;
}> = {
  [VoiceStyle.Neutral]: {
    google: { rate: "1.0", pitch: "0st" },
  },
  [VoiceStyle.Cheerful]: {
    google: { rate: "1.05", pitch: "+2st" },
  },
  [VoiceStyle.Serious]: {
    google: { rate: "0.95", pitch: "-2st" },
  },
  [VoiceStyle.Excited]: {
    google: { rate: "1.1", pitch: "+4st" },
  },
  [VoiceStyle.Calm]: {
    google: { rate: "0.9", pitch: "-1st" },
  },
  [VoiceStyle.Dramatic]: {
    google: { rate: "0.9", pitch: "-2st", volume: "+6.0dB" },
  },
  [VoiceStyle.Whisper]: {
    google: { volume: "-6.0dB", rate: "0.9" },
  },
  [VoiceStyle.News]: {
    google: { rate: "1.0", pitch: "0st" },
  },
  [VoiceStyle.Warm]: {
    google: { rate: "0.95", pitch: "-1st" },
  },
  [VoiceStyle.Professional]: {
    google: { rate: "1.0", pitch: "0st" },
  },
  [VoiceStyle.Triumphant]: {
    google: { rate: "1.05", pitch: "+2st", volume: "+6.0dB" },
  },
  [VoiceStyle.Empathetic]: {
    google: { rate: "0.9", pitch: "-1st" },
  },
  [VoiceStyle.Uncertain]: {
    google: { rate: "0.9", pitch: "+1st" },
  },
  [VoiceStyle.Relieved]: {
    google: { rate: "0.9", pitch: "-2st" },
  }
};
