/**
 * Shared Ad-Free Ambient Kiosk Mode Framework Contract
 *
 * Powers Meowstik's screensaver / smart-display mode across desktop monitors,
 * Debian touchscreen kiosks (kiosk, kiosk-2), and TVs — zero ads, pluggable cards.
 */

import { z } from "zod";

export const KIOSK_CARD_TYPES = [
  "clock-weather",
  "youtube",
  "local-media",
  "reminders",
  "fleet",
] as const;

export type KioskCardType = (typeof KIOSK_CARD_TYPES)[number];

export const kioskYouTubeItemSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(160),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/, "Invalid YouTube video ID"),
  category: z.string().trim().max(48).default("General"),
});

export type KioskYouTubeItem = z.infer<typeof kioskYouTubeItemSchema>;

export const kioskCardConfigSchema = z.object({
  type: z.enum(KIOSK_CARD_TYPES),
  label: z.string().trim().min(1).max(64),
  enabled: z.boolean().default(true),
  durationSeconds: z.number().int().min(5).max(600).default(30),
});

export type KioskCardConfig = z.infer<typeof kioskCardConfigSchema>;

export const kioskConfigSchema = z.object({
  /** Auto-enter /kiosk after N idle minutes anywhere in Meowstik (0 = disabled) */
  idleTimeoutMinutes: z.number().int().min(0).max(120).default(0),
  /** Whether cards rotate automatically while in /kiosk */
  autoRotate: z.boolean().default(true),
  /** Location used for free National Weather Service forecast & alerts */
  locationName: z.string().trim().min(1).max(100).default("Ocean Shores, WA"),
  latitude: z.number().min(-90).max(90).default(46.9737),
  longitude: z.number().min(-180).max(180).default(-124.1563),
  /** Display name for the current screen / node */
  displayLabel: z.string().trim().min(1).max(64).default("Meowstik Display"),
  /** Local directories scanned for the Local Media card (images/videos/audio) */
  localMediaPaths: z.array(z.string().trim().min(1).max(260)).max(12).default([]),
  /** Ordered pluggable cards shown in ambient rotation */
  cards: z.array(kioskCardConfigSchema).min(1),
  /** User's curated YouTube videos / live streams */
  youtubeQueue: z.array(kioskYouTubeItemSchema).max(50),
});

export type KioskConfig = z.infer<typeof kioskConfigSchema>;

export interface KioskWeatherAlert {
  id: string;
  event: string;
  severity: string;
  headline: string;
  ends: string | null;
}

export interface KioskWeatherPeriod {
  name: string;
  temperature: number;
  temperatureUnit: string;
  windSpeed: string;
  windDirection: string;
  shortForecast: string;
}

export interface KioskWeatherResponse {
  locationName: string;
  fetchedAt: string;
  current: KioskWeatherPeriod | null;
  upcoming: KioskWeatherPeriod[];
  alerts: KioskWeatherAlert[];
  error?: string;
}

export interface KioskLocalMediaItem {
  id: string;
  name: string;
  kind: "image" | "video" | "audio";
  folder: string;
  sizeBytes: number;
  modifiedAt: string;
  url: string;
}

export interface KioskDisplaySurface {
  id: string;
  label: string;
  width: number;
  height: number;
  activeCard: KioskCardType;
  lastSeenAt: string;
  online: boolean;
}

export const DEFAULT_KIOSK_CONFIG: KioskConfig = {
  idleTimeoutMinutes: 0,
  autoRotate: true,
  locationName: "Ocean Shores, WA",
  latitude: 46.9737,
  longitude: -124.1563,
  displayLabel: "Meowstik Ambient Display",
  localMediaPaths: [],
  cards: [
    {
      type: "clock-weather",
      label: "Clock & Weather",
      enabled: true,
      durationSeconds: 30,
    },
    {
      type: "youtube",
      label: "YouTube Queue",
      enabled: true,
      durationSeconds: 45,
    },
    {
      type: "local-media",
      label: "My Media Files",
      enabled: true,
      durationSeconds: 35,
    },
    {
      type: "reminders",
      label: "Reminders & Tasks",
      enabled: true,
      durationSeconds: 25,
    },
    {
      type: "fleet",
      label: "Display Surfaces",
      enabled: true,
      durationSeconds: 25,
    },
  ],
  youtubeQueue: [
    {
      id: "lofi-study",
      title: "Lofi Hip Hop Radio — Beats to Relax/Study To",
      videoId: "jfKfPfyJRdk",
      category: "Ambient",
    },
    {
      id: "nasa-earth",
      title: "NASA Live: Official Stream of Earth from the ISS",
      videoId: "xRPjKQtRXR8",
      category: "Live Cam",
    },
  ],
};

/**
 * Extracts an 11-character YouTube video ID from standard watch URLs,
 * short youtu.be links, embed/shorts URLs, or a bare 11-char ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();

    if (host === "youtu.be") {
      const seg = parsed.pathname.split("/").filter(Boolean)[0];
      return seg && /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
    }

    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      const vParam = parsed.searchParams.get("v");
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live")
      ) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Returns the next enabled card index (wrapping cleanly), or -1 if none enabled.
 */
export function getNextEnabledCardIndex(
  cards: ReadonlyArray<Pick<KioskCardConfig, "enabled">>,
  currentIndex: number,
  step: 1 | -1 = 1,
): number {
  const total = cards.length;
  if (total === 0) return -1;

  for (let offset = 1; offset <= total; offset++) {
    const candidate =
      (((currentIndex + step * offset) % total) + total) % total;
    if (cards[candidate]?.enabled) {
      return candidate;
    }
  }
  return -1;
}

/**
 * Safely merges partial user input onto defaults and guarantees all known
 * card types exist in the returned config.
 */
export function sanitizeKioskConfig(raw: unknown): KioskConfig {
  const parsed = kioskConfigSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  return DEFAULT_KIOSK_CONFIG;
}
