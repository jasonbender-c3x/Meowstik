/**
 * Shared Companion State Protocol (#253)
 *
 * Transport-agnostic state & viseme contract shared across:
 *   - Meowstik Web UI (draggable floating cat companion)
 *   - Chrome Extension Side Panel (browser-extension/side_panel)
 *   - Future desktop widgets, kiosks, and wearable companions
 */

export type CompanionMode =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "happy"
  | "alert";

export type VisemeShape = "closed" | "small" | "wide" | "open" | "round";

export interface CompanionLipSyncMetrics {
  /** Normalized mouth openness in [0, 1] */
  mouthOpen: number;
  /** Discrete viseme shape for stylized vector rendering */
  viseme: VisemeShape;
  /** Smoothed audio energy in [0, 1] for subtle aura / whisker pulse */
  energy: number;
  /** True when driven by real Web Audio analyser, synthetic cadence, or remote WS relay */
  source: "analyser" | "synthetic" | "silent" | "remote";
}

export interface CompanionStateSnapshot {
  mode: CompanionMode;
  lipSync: CompanionLipSyncMetrics;
  /** Explicit user-gated active-tab context toggle */
  shareActiveTab: boolean;
  /** Optional short caption/status line shown in the expanded companion card */
  subtitle: string;
  /** Monotonic timestamp (ms) of last update */
  updatedAt: number;
}

export const SILENT_LIP_SYNC: CompanionLipSyncMetrics = {
  mouthOpen: 0,
  viseme: "closed",
  energy: 0,
  source: "silent",
};

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Smooth asymmetric envelope: opens briskly on syllables, closes gently to
 * prevent mouth jitter between consonants.
 */
export function smoothEnvelope(
  previous: number,
  target: number,
  attack = 0.55,
  release = 0.25,
): number {
  const prev = clamp01(previous);
  const next = clamp01(target);
  const coeff = next > prev ? attack : release;
  return clamp01(prev + (next - prev) * coeff);
}

/**
 * Maps real-time Web Audio RMS + coarse spectral bands (all normalized 0..1)
 * to a stylized cat mouth opening and viseme shape.
 */
export function mapAudioBandToViseme(
  rms: number,
  lowBand: number,
  midBand: number,
  highBand: number,
): { mouthOpen: number; viseme: VisemeShape; energy: number } {
  const energy = clamp01(rms);
  // Noise floor gate so background hum keeps the mouth cleanly closed.
  if (energy < 0.04) {
    return { mouthOpen: 0, viseme: "closed", energy: 0 };
  }

  // Boost quiet speech slightly with a soft power curve so normal TTS looks expressive.
  const mouthOpen = clamp01(Math.pow((energy - 0.04) / 0.65, 0.72));

  if (mouthOpen < 0.14) {
    return { mouthOpen, viseme: "small", energy };
  }

  const low = clamp01(lowBand);
  const mid = clamp01(midBand);
  const high = clamp01(highBand);

  // "oo / oh" rounded vowels concentrate energy in lower frequencies.
  if (low > mid * 1.15 && low > high * 1.25) {
    return { mouthOpen, viseme: "round", energy };
  }
  // "ee / s / ch" bright sounds lean toward upper bands -> wider smile shape.
  if (high > mid * 1.05 && mouthOpen < 0.62) {
    return { mouthOpen, viseme: "wide", energy };
  }
  // Loud open vowels ("ah / eh")
  if (mouthOpen >= 0.52) {
    return { mouthOpen, viseme: "open", energy };
  }

  return { mouthOpen, viseme: "small", energy };
}

export interface CompanionActivityEntry {
  mode: CompanionMode;
  subtitle?: string;
  updatedAt: number;
}

export const COMPANION_MODE_PRIORITY: Record<CompanionMode, number> = {
  idle: 0,
  happy: 1,
  thinking: 2,
  listening: 3,
  speaking: 4,
  alert: 5,
};

/**
 * Resolves multiple concurrent companion activity sources (e.g. chat thinking,
 * mic listening, TTS speaking, live voice) into a single deterministic mode so
 * finishing a short TTS bridge returns cleanly to "thinking" instead of "idle".
 */
export function resolveCompanionActivity(
  activities: Iterable<CompanionActivityEntry>,
): { mode: CompanionMode; subtitle: string } {
  let winner: CompanionActivityEntry | null = null;
  for (const entry of activities) {
    if (!winner) {
      winner = entry;
      continue;
    }
    const entryRank = COMPANION_MODE_PRIORITY[entry.mode] ?? 0;
    const winnerRank = COMPANION_MODE_PRIORITY[winner.mode] ?? 0;
    if (
      entryRank > winnerRank ||
      (entryRank === winnerRank && entry.updatedAt >= winner.updatedAt)
    ) {
      winner = entry;
    }
  }
  return winner
    ? { mode: winner.mode, subtitle: winner.subtitle ?? "" }
    : { mode: "idle", subtitle: "" };
}

/**
 * Natural syllable-paced synthetic lip-sync fallback when browser
 * `speechSynthesis` plays without exposing raw PCM audio samples.
 */
export function synthesizeSpeechCadence(
  elapsedMs: number,
): CompanionLipSyncMetrics {
  const t = Math.max(0, elapsedMs) / 1000;
  // Blend two incommensurate syllable oscillators plus a short breath pause.
  const phrase = 0.5 + 0.5 * Math.sin(t * 2.1);
  const syllable = 0.5 + 0.5 * Math.sin(t * 14.5 + Math.sin(t * 4.3));
  const breathGate = phrase < 0.12 ? 0.08 : 1;
  const mouthOpen = clamp01(syllable * 0.82 * breathGate);

  let viseme: VisemeShape = "closed";
  if (mouthOpen >= 0.58) {
    viseme = Math.sin(t * 6.2) > 0.25 ? "round" : "open";
  } else if (mouthOpen >= 0.3) {
    viseme = Math.cos(t * 9.1) > 0 ? "wide" : "small";
  } else if (mouthOpen >= 0.1) {
    viseme = "small";
  }

  return {
    mouthOpen,
    viseme,
    energy: clamp01(mouthOpen * 0.9),
    source: "synthetic",
  };
}

export const COMPANION_WS_PATH = "/ws/companion";
export const COMPANION_LIPSYNC_MIN_INTERVAL_MS = 33;

const VALID_COMPANION_MODES: ReadonlySet<CompanionMode> = new Set([
  "idle",
  "listening",
  "thinking",
  "speaking",
  "happy",
  "alert",
]);

const VALID_VISEMES: ReadonlySet<VisemeShape> = new Set([
  "closed",
  "small",
  "wide",
  "open",
  "round",
]);

export interface CompanionWireStateMessage {
  type: "companion:state";
  senderId: string;
  mode: CompanionMode;
  subtitle: string;
  mouthOpen: number;
  viseme: VisemeShape;
  energy: number;
  updatedAt: number;
}

export interface CompanionWireLipSyncMessage {
  type: "companion:lipsync";
  senderId: string;
  mouthOpen: number;
  viseme: VisemeShape;
  energy: number;
  updatedAt: number;
}

export interface CompanionWireHelloMessage {
  type: "companion:hello";
  senderId: string;
  role?: "web" | "kiosk" | "extension" | "wearable";
}

export type CompanionWireMessage =
  | CompanionWireStateMessage
  | CompanionWireLipSyncMessage
  | CompanionWireHelloMessage;

export function createIdleCompanionWireState(
  senderId = "server",
): CompanionWireStateMessage {
  return {
    type: "companion:state",
    senderId,
    mode: "idle",
    subtitle: "",
    mouthOpen: 0,
    viseme: "closed",
    energy: 0,
    updatedAt: Date.now(),
  };
}

function sanitizeViseme(value: unknown): VisemeShape {
  if (typeof value === "string" && VALID_VISEMES.has(value as VisemeShape)) {
    return value as VisemeShape;
  }
  return "closed";
}

function sanitizeMode(value: unknown): CompanionMode | null {
  if (typeof value === "string" && VALID_COMPANION_MODES.has(value as CompanionMode)) {
    return value as CompanionMode;
  }
  return null;
}

export function parseCompanionWireMessage(
  raw: unknown,
): CompanionWireMessage | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const record = obj as Record<string, unknown>;
  const type = record.type;
  const senderId =
    typeof record.senderId === "string" && record.senderId.trim().length > 0
      ? record.senderId.slice(0, 80)
      : "unknown";
  const updatedAt =
    typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : Date.now();

  if (type === "companion:state") {
    const mode = sanitizeMode(record.mode);
    if (!mode) return null;
    const subtitle =
      typeof record.subtitle === "string" ? record.subtitle.slice(0, 160) : "";
    const mouthOpen = mode === "speaking" ? clamp01(Number(record.mouthOpen)) : 0;
    const energy = mode === "speaking" ? clamp01(Number(record.energy)) : 0;
    const viseme = mode === "speaking" ? sanitizeViseme(record.viseme) : "closed";
    return {
      type: "companion:state",
      senderId,
      mode,
      subtitle,
      mouthOpen,
      viseme,
      energy,
      updatedAt,
    };
  }

  if (type === "companion:lipsync") {
    return {
      type: "companion:lipsync",
      senderId,
      mouthOpen: clamp01(Number(record.mouthOpen)),
      viseme: sanitizeViseme(record.viseme),
      energy: clamp01(Number(record.energy)),
      updatedAt,
    };
  }

  if (type === "companion:hello") {
    const role =
      record.role === "web" ||
      record.role === "kiosk" ||
      record.role === "extension" ||
      record.role === "wearable"
        ? record.role
        : undefined;
    return {
      type: "companion:hello",
      senderId,
      role,
    };
  }

  return null;
}
