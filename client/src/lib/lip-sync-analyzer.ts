/**
 * Real-Time Web Audio Lip-Sync Analyzer (#253)
 *
 * Samples an attached AnalyserNode on requestAnimationFrame to compute
 * smoothed mouth openness and viseme shape, with an automatic synthetic
 * cadence driver for browser SpeechSynthesis playback.
 */

import {
  type CompanionLipSyncMetrics,
  SILENT_LIP_SYNC,
  clamp01,
  mapAudioBandToViseme,
  smoothEnvelope,
  synthesizeSpeechCadence,
} from "@shared/companion-protocol";

export type LipSyncCallback = (metrics: CompanionLipSyncMetrics) => void;

export class LipSyncAnalyzer {
  private analyser: AnalyserNode | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private rafId: number | null = null;
  private smoothedMouth = 0;
  private smoothedEnergy = 0;
  private mode: "idle" | "analyser" | "synthetic" = "idle";
  private syntheticStartMs = 0;
  private onFrame: LipSyncCallback;

  constructor(onFrame: LipSyncCallback) {
    this.onFrame = onFrame;
  }

  /**
   * Ensures a single AnalyserNode exists on the given AudioContext and
   * connects it to destination so any AudioBufferSourceNode can route through it.
   */
  ensureAnalyser(ctx: AudioContext): AnalyserNode {
    if (this.analyser && this.analyser.context === ctx) {
      return this.analyser;
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    analyser.connect(ctx.destination);

    this.analyser = analyser;
    this.timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    return analyser;
  }

  startAnalyser() {
    this.mode = "analyser";
    this.ensureLoop();
  }

  startSynthetic() {
    this.mode = "synthetic";
    this.syntheticStartMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    this.ensureLoop();
  }

  stop() {
    this.mode = "idle";
    if (this.rafId !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.smoothedMouth = 0;
    this.smoothedEnergy = 0;
    this.onFrame({ ...SILENT_LIP_SYNC });
  }

  private ensureLoop() {
    if (this.rafId !== null || typeof requestAnimationFrame === "undefined") {
      return;
    }
    const tick = (now: number) => {
      if (this.mode === "idle") {
        this.rafId = null;
        return;
      }

      if (this.mode === "synthetic") {
        const metrics = synthesizeSpeechCadence(now - this.syntheticStartMs);
        this.smoothedMouth = smoothEnvelope(
          this.smoothedMouth,
          metrics.mouthOpen,
        );
        this.smoothedEnergy = smoothEnvelope(
          this.smoothedEnergy,
          metrics.energy,
        );
        this.onFrame({
          ...metrics,
          mouthOpen: this.smoothedMouth,
          energy: this.smoothedEnergy,
        });
      } else if (this.analyser && this.timeData && this.freqData) {
        this.analyser.getByteTimeDomainData(this.timeData);
        this.analyser.getByteFrequencyData(this.freqData);

        let sumSq = 0;
        for (let i = 0; i < this.timeData.length; i++) {
          const centered = (this.timeData[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / this.timeData.length) * 2.4;

        const bins = this.freqData.length;
        const lowEnd = Math.max(1, Math.floor(bins * 0.14));
        const midEnd = Math.max(lowEnd + 1, Math.floor(bins * 0.45));
        const lowBand = averageBand(this.freqData, 0, lowEnd);
        const midBand = averageBand(this.freqData, lowEnd, midEnd);
        const highBand = averageBand(this.freqData, midEnd, bins);

        const mapped = mapAudioBandToViseme(rms, lowBand, midBand, highBand);
        this.smoothedMouth = smoothEnvelope(
          this.smoothedMouth,
          mapped.mouthOpen,
        );
        this.smoothedEnergy = smoothEnvelope(
          this.smoothedEnergy,
          mapped.energy,
        );

        this.onFrame({
          mouthOpen: this.smoothedMouth,
          viseme: this.smoothedMouth < 0.05 ? "closed" : mapped.viseme,
          energy: this.smoothedEnergy,
          source: "analyser",
        });
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }
}

function averageBand(
  data: Uint8Array,
  start: number,
  end: number,
): number {
  if (end <= start) return 0;
  let sum = 0;
  for (let i = start; i < end; i++) {
    sum += data[i];
  }
  return clamp01(sum / ((end - start) * 255));
}
