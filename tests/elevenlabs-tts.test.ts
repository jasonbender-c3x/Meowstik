import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceStyle } from "../shared/voice-styles";

vi.mock("../server/integrations/expressive-tts", () => ({
  generateSingleSpeakerAudio: vi.fn().mockResolvedValue({ success: true, audioBase64: "google" }),
}));

import { selectTTSProvider, synthesizeSpeech } from "../server/integrations/voice-synthesis";
import { generateSingleSpeakerAudio } from "../server/integrations/expressive-tts";

describe("ElevenLabs voice synthesis", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("keeps Google as the default and rejects guest or unknown provider selections", () => {
    vi.stubEnv("TTS_PROVIDER", "");
    expect(() => selectTTSProvider(undefined, true)).toThrow("Unsupported");
    vi.stubEnv("TTS_PROVIDER", "google");
    expect(selectTTSProvider(undefined, false)).toBe("google");
    expect(() => selectTTSProvider("elevenlabs", false)).toThrow("Authentication required");
    expect(() => selectTTSProvider("other", true)).toThrow("Unsupported");
  });

  it("uses configured personas for styles and explicit voice changes", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key");
    vi.stubEnv("ELEVENLABS_VOICE_DEFAULT", "default123");
    vi.stubEnv("ELEVENLABS_VOICE_WARM", "warm123");
    vi.stubEnv("ELEVENLABS_VOICE_PROFESSIONAL", "clinical123");
    vi.stubEnv("ELEVENLABS_VOICE_COMEDIC", "comic123");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new TextEncoder().encode("audio").buffer,
    });
    vi.stubGlobal("fetch", fetchMock);

    for (const [style, voice, id] of [
      [VoiceStyle.Warm, undefined, "warm123"],
      [VoiceStyle.Professional, undefined, "clinical123"],
      [VoiceStyle.Cheerful, undefined, "comic123"],
      [VoiceStyle.Warm, "Puck", "comic123"],
      [VoiceStyle.Neutral, "Charon", "clinical123"],
      [VoiceStyle.Neutral, undefined, "default123"],
    ] as const) {
      const result = await synthesizeSpeech({ style, cleanText: "Hello" }, voice, "elevenlabs");
      expect(result).toMatchObject({ success: true, audioBase64: "YXVkaW8=", mimeType: "audio/mpeg" });
      expect(fetchMock).toHaveBeenLastCalledWith(
        `https://api.elevenlabs.io/v1/text-to-speech/${id}`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ text: "Hello", model_id: "eleven_multilingual_v2" }),
        }),
      );
    }
  });

  it("falls back to the configured default persona and never exposes provider errors", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key");
    vi.stubEnv("ELEVENLABS_VOICE_DEFAULT", "default123");
    vi.stubEnv("ELEVENLABS_VOICE_WARM", "");
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    vi.stubGlobal("fetch", fetchMock);
    expect(await synthesizeSpeech({ style: VoiceStyle.Warm, cleanText: "Hello" }, undefined, "elevenlabs"))
      .toEqual({ success: false, error: "ElevenLabs request failed (429)" });
    expect(fetchMock.mock.calls[0][0]).toContain("/default123");
    fetchMock.mockRejectedValue(new Error("sensitive provider details"));
    expect(await synthesizeSpeech({ style: VoiceStyle.Neutral, cleanText: "Hello" }, undefined, "elevenlabs"))
      .toEqual({ success: false, error: "ElevenLabs request failed" });
  });

  it("rejects missing configuration, invalid IDs and oversized text before network access", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("ELEVENLABS_VOICE_DEFAULT", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const speech = { style: VoiceStyle.Neutral, cleanText: "Hello" };
    expect((await synthesizeSpeech(speech, undefined, "elevenlabs")).success).toBe(false);
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key");
    vi.stubEnv("ELEVENLABS_VOICE_DEFAULT", "../bad");
    expect((await synthesizeSpeech(speech, undefined, "elevenlabs")).success).toBe(false);
    vi.stubEnv("ELEVENLABS_VOICE_DEFAULT", "default123");
    expect((await synthesizeSpeech({ ...speech, cleanText: "x".repeat(4001) }, undefined, "elevenlabs")).success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves the Google synthesis path", async () => {
    const speech = { style: VoiceStyle.Calm, cleanText: "Hello" };
    expect(await synthesizeSpeech(speech, "Kore", "google")).toEqual({ success: true, audioBase64: "google" });
    expect(generateSingleSpeakerAudio).toHaveBeenCalledWith(speech, "Kore");
  });
});
