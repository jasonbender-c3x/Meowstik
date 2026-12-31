import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

import { SpeechService } from "../server/services/speech";

describe("cloud speech transcription", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLOUD_PROJECT", "test-project");
    generateContent.mockReset();
  });

  afterEach(() => vi.unstubAllEnvs());

  it("sends recorded audio and language to Gemini", async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({ segments: [{ speakerId: "Speaker A", text: " Hello world. " }] }),
    });
    const result = await new SpeechService().transcribe({
      audioBase64: "YXVkaW8=",
      mimeType: "audio/mp4",
      language: "en-US",
    });

    expect(result).toEqual({
      transcript: "Hello world.",
      speakerSegments: [{ speakerId: "Speaker 1", text: "Hello world." }],
      source: "gemini",
    });
    expect(generateContent).toHaveBeenCalledWith(expect.objectContaining({
      config: { responseMimeType: "application/json" },
      contents: [expect.objectContaining({
        parts: [
          expect.objectContaining({
            text: expect.stringContaining("diarize every speaker turn"),
          }),
          { inlineData: { mimeType: "audio/mp4", data: "YXVkaW8=" } },
        ],
      })],
    }));
  });

  it("preserves turn order and consistently normalizes speaker labels", async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        segments: [
          { speakerId: "voice-a", text: "Hi." },
          { speakerId: "voice-b", text: "Hello." },
          { speakerId: "voice-a", text: "How are you?" },
          { speakerId: "", text: "invalid" },
        ],
      }),
    });
    const result = await new SpeechService().transcribe({
      audioBase64: "YXVkaW8=",
      mimeType: "audio/webm",
    });

    expect(result.transcript).toBe("Hi. Hello. How are you?");
    expect(result.speakerSegments).toEqual([
      { speakerId: "Speaker 1", text: "Hi." },
      { speakerId: "Speaker 2", text: "Hello." },
      { speakerId: "Speaker 1", text: "How are you?" },
    ]);
  });

  it("rejects unsupported and oversized audio without calling Gemini", async () => {
    const service = new SpeechService();
    expect((await service.transcribe({ audioBase64: "YQ==", mimeType: "audio/invalid" })).error)
      .toContain("Unsupported audio format");
    expect((await service.transcribe({
      audioBase64: Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64"),
      mimeType: "audio/webm",
    })).error).toContain("too large");
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("reports missing configuration and provider failures", async () => {
    vi.stubEnv("GOOGLE_CLOUD_PROJECT", "");
    expect((await new SpeechService().transcribe({ audioBase64: "YQ==", mimeType: "audio/webm" })).error)
      .toContain("Vertex AI");
    vi.stubEnv("GOOGLE_CLOUD_PROJECT", "test-project");
    generateContent.mockRejectedValue(new Error("provider details"));
    expect((await new SpeechService().transcribe({ audioBase64: "YQ==", mimeType: "audio/webm" })).error)
      .toBe("Cloud transcription failed. Please try again.");
  });

  it("accepts codec parameters and normalizes audio MIME types", async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({ segments: [{ speakerId: "speaker-a", text: "Hello." }] }),
    });
    await new SpeechService().transcribe({
      audioBase64: "YXVkaW8=",
      mimeType: "Audio/WebM;codecs=opus",
    });

    expect(generateContent).toHaveBeenCalledWith(expect.objectContaining({
      contents: [expect.objectContaining({
        parts: [
          expect.any(Object),
          { inlineData: { mimeType: "audio/webm", data: "YXVkaW8=" } },
        ],
      })],
    }));
  });
});
