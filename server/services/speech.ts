
/**
 * =============================================================================
 * MEOWSTIC CHAT - SPEECH SERVICE
 * =============================================================================
 * 
 * Provides speech-to-text transcription using Google Gemini.
 * 
 * The service accepts audio data (base64 encoded) and returns transcribed text.
 * It uses the Gemini model's audio understanding capabilities for transcription.
 * 
 * ARCHITECTURE:
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │                              CLIENT                                      │
 * │  ┌───────────────────┐    ┌────────────────────────────────────────────┐│
 * │  │ Record Audio      │                                                   │
 * │  └───────────────────┘                                                   │
 * │          │                                                               │
 * │          ▼                                                               │
 * │  ┌───────────────────────────────────────────────────────────────────┐  │
 * │  │ Send audio blob to backend                                        │  │
 * │  └───────────────────────────────────────────────────────────────────┘  │
 * └─────────────────────────────────────────────────────────────────────────┘
 *                                    │
 *                                    ▼
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │                              SERVER                                      │
 * │  ┌───────────────────────────────────────────────────────────────────┐  │
 * │  │ Speech Service: Gemini Audio Transcription                        │  │
 * │  │ - Accepts: base64 audio, mimeType                                 │  │
 * │  │ - Returns: transcribed text                                       │  │
 * │  └───────────────────────────────────────────────────────────────────┘  │
 * └─────────────────────────────────────────────────────────────────────────┘
 * =============================================================================
 */

import { GoogleGenAI } from "@google/genai";
import { createGoogleGenAI, isVertexAIConfigured } from "./google-genai";

const MAX_AUDIO_SIZE_BYTES = 10 * 1024 * 1024; // 10MB limit for audio uploads

/**
 * Speech transcription request parameters
 */
export interface TranscriptionRequest {
  audioBase64: string;
  mimeType: string;
  language?: string;
}

export interface SpeakerSegment {
  speakerId: string;
  text: string;
}

/**
 * Speech transcription response
 */
export interface TranscriptionResponse {
  transcript: string;
  speakerSegments?: SpeakerSegment[];
  confidence?: number;
  source: "gemini" | "fallback";
  error?: string;
}

/**
 * Service availability status
 */
export interface ServiceStatus {
  available: boolean;
  reason?: string;
}

/**
 * SpeechService
 * 
 * Handles audio-to-text transcription using Gemini's multimodal capabilities.
 * Falls back gracefully if transcription fails.
 */
export class SpeechService {
  private genAI: GoogleGenAI | null = null;
  private isAvailable: boolean = false;

  constructor() {
    if (isVertexAIConfigured()) {
      this.genAI = createGoogleGenAI();
      this.isAvailable = true;
    } else {
      console.warn("[SpeechService] GEMINI_API_KEY not found - transcription unavailable");
      console.warn("[SpeechService] Vertex AI not configured - transcription will rely on frontend");
    }
  }

  /**
   * Check if the backend transcription service is available
   */
  getServiceStatus(): ServiceStatus {
    return {
      available: this.isAvailable,
      reason: this.isAvailable ? undefined : "Vertex AI not configured"
    };
  }

  /**
   * Validate audio data before processing
   */
  private validateAudioData(audioBase64: string, mimeType: string): string | null {
    const audioSize = Buffer.from(audioBase64, "base64").length;
    
    if (audioSize > MAX_AUDIO_SIZE_BYTES) {
      return `Audio file too large: ${(audioSize / 1024 / 1024).toFixed(2)}MB exceeds ${MAX_AUDIO_SIZE_BYTES / 1024 / 1024}MB limit`;
    }

    const supportedMimeTypes = ["audio/webm", "audio/mp3", "audio/mp4", "audio/wav", "audio/ogg", "audio/mpeg", "audio/aac", "audio/flac"];
    if (!supportedMimeTypes.includes(mimeType)) {
    const supportedMimeTypes = ["audio/webm", "audio/mp4", "audio/mp3", "audio/wav", "audio/ogg", "audio/mpeg"];
    if (!supportedMimeTypes.some(type => mimeType.toLowerCase().startsWith(type))) {
      return `Unsupported audio format: ${mimeType}`;
    }

    return null;
  }

  /**
   * Transcribe audio using Gemini's audio understanding
   * 
   * @param request - Audio data and metadata
   * @returns Transcription result
   */
  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResponse> {
    if (!this.isAvailable || !this.genAI) {
      return {
        transcript: "",
        source: "fallback",
        error: "Cloud transcription unavailable: GEMINI_API_KEY is not configured"
      };
    }

    const validationError = this.validateAudioData(request.audioBase64, request.mimeType);
    if (validationError) {
      return {
        transcript: "",
        source: "fallback",
        error: validationError
      };
    }

    try {
      const prompt = `Transcribe this audio exactly as spoken and diarize every speaker turn. Assign consistent anonymous labels ("Speaker 1", "Speaker 2", etc.) based only on distinct voices; do not guess names or other identities. Keep consecutive turns separate when the speaker changes, and do not invent speech. ${
        request.language ? `The language is ${request.language}. ` : ""
      }Return only valid JSON in this format: {"segments":[{"speakerId":"Speaker 1","text":"spoken words"}]}.`;

      const response = await this.genAI.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: request.mimeType,
                data: request.audioBase64
              }
            }
          ]
        }],
        config: {
          responseMimeType: "application/json",
        }
      });

      const parsed = JSON.parse(response.text || "{}") as { segments?: unknown };
      if (!Array.isArray(parsed.segments)) {
        throw new Error("Invalid speaker segment response");
      }

      const speakerIds = new Map<string, string>();
      const speakerSegments = parsed.segments.flatMap((segment): SpeakerSegment[] => {
        if (!segment || typeof segment !== "object") return [];
        const { speakerId, text } = segment as Record<string, unknown>;
        if (typeof speakerId !== "string" || !speakerId.trim() || typeof text !== "string" || !text.trim()) return [];
        const normalizedSpeakerId = speakerId.trim();
        if (!speakerIds.has(normalizedSpeakerId)) {
          speakerIds.set(normalizedSpeakerId, `Speaker ${speakerIds.size + 1}`);
        }
        return [{ speakerId: speakerIds.get(normalizedSpeakerId)!, text: text.trim() }];
      });

      return {
        transcript: speakerSegments.map(segment => segment.text).join(" "),
        speakerSegments,
        source: "gemini"
      };
    } catch {
      console.error("[SpeechService] Transcription failed");
      return {
        transcript: "",
        source: "fallback",
        error: "Cloud transcription failed. Please try again."
        error: "Transcription failed"
      };
    }
  }

  /**
   * Transcribe audio from a URL or file path
   * Useful for transcribing attached audio files
   */
  async transcribeFromUrl(url: string, mimeType: string): Promise<TranscriptionResponse> {
    if (!this.isAvailable || !this.genAI) {
      return {
        transcript: "",
        source: "fallback",
        error: "Backend transcription not available"
      };
    }

    try {
      const response = await fetch(url);
      const arrayBuffer = await response.arrayBuffer();
      const base64 = Buffer.from(arrayBuffer).toString("base64");

      return this.transcribe({
        audioBase64: base64,
        mimeType: mimeType
      });
    } catch (error: any) {
      return {
        transcript: "",
        source: "fallback",
        error: error.message || "Failed to fetch audio"
      };
    }
  }
}

export const speechService = new SpeechService();



