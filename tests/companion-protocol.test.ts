import { describe, expect, it } from "vitest";
import {
  clamp01,
  COMPANION_WS_PATH,
  createIdleCompanionWireState,
  mapAudioBandToViseme,
  parseCompanionWireMessage,
  resolveCompanionActivity,
  smoothEnvelope,
  synthesizeSpeechCadence,
} from "../shared/companion-protocol";

describe("companion-protocol", () => {
  it("clamps invalid and out-of-range values safely", () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(1.8)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(0.42)).toBe(0.42);
  });

  it("keeps mouth closed below the noise floor", () => {
    const res = mapAudioBandToViseme(0.01, 0.01, 0.01, 0.01);
    expect(res.mouthOpen).toBe(0);
    expect(res.viseme).toBe("closed");
    expect(res.energy).toBe(0);
  });

  it("classifies low-heavy energy as rounded vowels and high-heavy moderate energy as wide", () => {
    const round = mapAudioBandToViseme(0.35, 0.8, 0.3, 0.1);
    expect(round.viseme).toBe("round");
    expect(round.mouthOpen).toBeGreaterThan(0.3);

    const wide = mapAudioBandToViseme(0.22, 0.1, 0.25, 0.75);
    expect(wide.viseme).toBe("wide");

    const open = mapAudioBandToViseme(0.58, 0.4, 0.6, 0.35);
    expect(open.viseme).toBe("open");
    expect(open.mouthOpen).toBeGreaterThan(0.52);
  });

  it("opens faster on attack than it closes on release", () => {
    const attackStep = smoothEnvelope(0, 1, 0.6, 0.2);
    const releaseStep = smoothEnvelope(1, 0, 0.6, 0.2);
    expect(attackStep).toBeCloseTo(0.6);
    expect(releaseStep).toBeCloseTo(0.8);
  });

  it("generates bounded synthetic speech cadence metrics", () => {
    for (let ms = 0; ms <= 3000; ms += 125) {
      const frame = synthesizeSpeechCadence(ms);
      expect(frame.source).toBe("synthetic");
      expect(frame.mouthOpen).toBeGreaterThanOrEqual(0);
      expect(frame.mouthOpen).toBeLessThanOrEqual(1);
      expect(["closed", "small", "wide", "open", "round"]).toContain(
        frame.viseme,
      );
    }
  });

  it("resolves concurrent companion activities by priority and returns cleanly to thinking when speech ends", () => {
    // Empty defaults to idle
    expect(resolveCompanionActivity([])).toEqual({ mode: "idle", subtitle: "" });

    // Speaking takes precedence over thinking while a TTS bridge plays
    expect(
      resolveCompanionActivity([
        { mode: "thinking", subtitle: "Thinking…", updatedAt: 100 },
        { mode: "speaking", subtitle: "Speaking…", updatedAt: 120 },
      ]),
    ).toEqual({ mode: "speaking", subtitle: "Speaking…" });

    // Once speaking clears, thinking remains active seamlessly
    expect(
      resolveCompanionActivity([
        { mode: "thinking", subtitle: "Thinking…", updatedAt: 100 },
      ]),
    ).toEqual({ mode: "thinking", subtitle: "Thinking…" });

    // Listening outranks thinking during voice capture
    expect(
      resolveCompanionActivity([
        { mode: "thinking", subtitle: "Thinking…", updatedAt: 100 },
        { mode: "listening", subtitle: "Listening…", updatedAt: 105 },
      ]),
    ).toEqual({ mode: "listening", subtitle: "Listening…" });

    // Alert outranks speaking; equal-priority entries prefer the newest update
    expect(
      resolveCompanionActivity([
        { mode: "speaking", subtitle: "Speaking…", updatedAt: 200 },
        { mode: "alert", subtitle: "Attention", updatedAt: 150 },
      ]),
    ).toEqual({ mode: "alert", subtitle: "Attention" });

    expect(
      resolveCompanionActivity([
        { mode: "thinking", subtitle: "Older", updatedAt: 100 },
        { mode: "thinking", subtitle: "Newer", updatedAt: 200 },
      ]),
    ).toEqual({ mode: "thinking", subtitle: "Newer" });
  });

  it("parses and sanitizes companion WebSocket wire messages safely", () => {
    expect(COMPANION_WS_PATH).toBe("/ws/companion");
    expect(createIdleCompanionWireState("server").mode).toBe("idle");

    const speakingMsg = parseCompanionWireMessage(
      JSON.stringify({
        type: "companion:state",
        senderId: "tab-1",
        mode: "speaking",
        subtitle: "Speaking…",
        mouthOpen: 1.7,
        viseme: "open",
        energy: -0.2,
        updatedAt: 1234,
      }),
    );
    expect(speakingMsg).toEqual({
      type: "companion:state",
      senderId: "tab-1",
      mode: "speaking",
      subtitle: "Speaking…",
      mouthOpen: 1,
      viseme: "open",
      energy: 0,
      updatedAt: 1234,
    });

    // Non-speaking state frames force mouth closed
    const thinkingMsg = parseCompanionWireMessage({
      type: "companion:state",
      senderId: "tab-1",
      mode: "thinking",
      subtitle: "Thinking…",
      mouthOpen: 0.9,
      viseme: "open",
      energy: 0.8,
      updatedAt: 2000,
    });
    expect(thinkingMsg).toMatchObject({
      type: "companion:state",
      mode: "thinking",
      mouthOpen: 0,
      viseme: "closed",
      energy: 0,
    });

    // Compact lip-sync frame clamps values and falls back on unknown visemes
    const lipMsg = parseCompanionWireMessage({
      type: "companion:lipsync",
      senderId: "tab-1",
      mouthOpen: 0.64,
      viseme: "unknown-shape",
      energy: 0.5,
      updatedAt: 3000,
    });
    expect(lipMsg).toEqual({
      type: "companion:lipsync",
      senderId: "tab-1",
      mouthOpen: 0.64,
      viseme: "closed",
      energy: 0.5,
      updatedAt: 3000,
    });

    // Rejects invalid modes, unknown message types, and malformed JSON
    expect(parseCompanionWireMessage("{not-json")).toBeNull();
    expect(parseCompanionWireMessage({ type: "companion:state", mode: "flying" })).toBeNull();
    expect(parseCompanionWireMessage({ type: "other:event" })).toBeNull();
  });
});
