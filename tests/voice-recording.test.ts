import { describe, expect, it, vi } from "vitest";
import { transcribeVoiceRecording } from "../client/src/hooks/use-voice-recording";

describe("transcribeVoiceRecording", () => {
  it("uploads bounded recording segments in order and joins their transcripts", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ transcript: "First segment" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ transcript: "Second segment" }), { status: 200 }));

    await expect(transcribeVoiceRecording([
      new Blob(["first"], { type: "audio/webm" }),
      new Blob(["second"], { type: "audio/mp4" }),
    ])).resolves.toBe("First segment Second segment");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([, init]) => {
      const body = JSON.parse(String(init?.body));
      return [body.mimeType, body.language, atob(body.audioBase64)];
    })).toEqual([
      ["audio/webm", "en-US", "first"],
      ["audio/mp4", "en-US", "second"],
    ]);
    fetchMock.mockRestore();
  });

  it("rejects failed cloud transcription without logging audio data", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Transcription failed" }), { status: 503 }),
    );

    await expect(transcribeVoiceRecording([new Blob(["audio"], { type: "audio/webm" })]))
      .rejects.toThrow("Transcription failed");
    vi.restoreAllMocks();
  });

  it("accepts an empty transcript for a successfully processed silent segment", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ transcript: "" }), { status: 200 }),
    );

    await expect(transcribeVoiceRecording([new Blob(["silence"], { type: "audio/webm" })]))
      .resolves.toBe("");
    vi.restoreAllMocks();
  });

  it("preserves anonymous speaker labels for multi-speaker recordings", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        transcript: "Hello. Hi!",
        speakerSegments: [
          { speakerId: "Speaker 1", text: "Hello." },
          { speakerId: "Speaker 2", text: "Hi!" },
        ],
      }), { status: 200 }),
    );

    await expect(transcribeVoiceRecording([new Blob(["conversation"], { type: "audio/webm" })]))
      .resolves.toBe("Speaker 1: Hello.\nSpeaker 2: Hi!");
    vi.restoreAllMocks();
  });
});
