/**
 * Lyria music generation integration.
 *
 * Uses the current non-realtime Gemini music models. The legacy
 * `lyria-realtime-exp` endpoint is deprecated and does not reliably return
 * audio through the server SDK.
 */

import { createGoogleGenAI, isVertexAIConfigured } from "../services/google-genai";

export interface MusicGenerationParams {
  prompt: string;
  negativePrompt?: string;
  bpm?: number;
  density?: number;
  brightness?: number;
  scale?: string;
  mode?: "QUALITY" | "DIVERSITY" | "VOCALIZATION";
  seed?: number;
  model?: "lyria-3-clip-preview" | "lyria-3.5";
}

export interface MusicGenerationResult {
  success: boolean;
  audioBase64?: string;
  mimeType?: string;
  duration?: number;
  error?: string;
  description?: string;
}

export async function generateMusic(params: MusicGenerationParams): Promise<MusicGenerationResult> {
  if (!isVertexAIConfigured()) {
    return {
      success: false,
      error: "Google AI credentials are not configured. Add credentials to use music generation.",
    };
  }

  try {
    const client = createGoogleGenAI();
    const response = await client.models.generateContent({
      model: params.model || "lyria-3-clip-preview",
      contents: buildMusicPrompt(params),
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const textParts: string[] = [];

    for (const part of parts) {
      if (part.text) textParts.push(part.text);
      if (part.inlineData?.data) {
        return {
          success: true,
          audioBase64: part.inlineData.data,
          mimeType: part.inlineData.mimeType || "audio/mpeg",
          duration: params.model === "lyria-3.5" ? 120 : 30,
          description: textParts.join("\n\n") || `Generated ${params.prompt}`,
        };
      }
    }

    throw new Error("Lyria returned no audio data");
  } catch (error) {
    console.error("[Lyria] Generation error:", error);
    return {
      success: false,
      error: error instanceof Error ? `Music generation failed: ${error.message}` : "Music generation failed",
    };
  }
}

export async function checkLyriaAvailability(): Promise<{
  available: boolean;
  models: string[];
  message?: string;
}> {
  return {
    available: isVertexAIConfigured(),
    models: ["lyria-3-clip-preview", "lyria-3.5"],
    message: isVertexAIConfigured()
      ? undefined
      : "Google AI credentials are not configured.",
  };
}

function buildMusicPrompt(params: MusicGenerationParams): string {
  const parts: string[] = [`Create music: ${params.prompt}`];
  if (params.negativePrompt) parts.push(`Avoid: ${params.negativePrompt}`);
  if (params.bpm) parts.push(`Tempo: ${params.bpm} BPM`);
  if (params.density !== undefined) parts.push(`Density: ${Math.round(params.density * 100)}%`);
  if (params.brightness !== undefined) parts.push(`Brightness: ${Math.round(params.brightness * 100)}%`);
  if (params.scale) parts.push(`Key and scale: ${params.scale.replace("_", " ")}`);
  if (params.mode === "VOCALIZATION") parts.push("Include expressive vocals if musically appropriate.");
  if (params.mode === "QUALITY") parts.push("Prioritize polished production and clear stereo audio.");
  if (params.mode === "DIVERSITY") parts.push("Explore an inventive and varied arrangement.");
  return parts.join("\n");
}
