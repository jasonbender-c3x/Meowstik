import { describe, expect, it } from "vitest";
import {
  clamp01,
  mapAudioBandToViseme,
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
});
