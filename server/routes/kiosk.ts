/**
 * Ambient Kiosk Mode API Routes
 *
 * Provides:
 *  - Persisted kiosk template & rotation config (.local/kiosk-config.json)
 *  - Zero-key, zero-ad National Weather Service forecasts & active advisories
 *  - Dynamic Display Surface heartbeat registry (machines come online/offline freely)
 *  - Local Media library scanner & safe file streaming for photos/videos/audio
 */

import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import {
  DEFAULT_KIOSK_CONFIG,
  KIOSK_CARD_TYPES,
  type KioskConfig,
  type KioskDisplaySurface,
  type KioskLocalMediaItem,
  type KioskWeatherAlert,
  type KioskWeatherPeriod,
  type KioskWeatherResponse,
  kioskConfigSchema,
  sanitizeKioskConfig,
} from "@shared/kiosk";

const router = Router();

const CONFIG_DIR = path.resolve(process.cwd(), ".local");
const CONFIG_PATH = path.join(CONFIG_DIR, "kiosk-config.json");
const NWS_USER_AGENT = "MeowstikAmbientKiosk/1.0 (local-home-hub)";

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mkv", ".mov"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".flac", ".m4a"]);

interface WeatherCacheEntry {
  key: string;
  expiresAt: number;
  payload: KioskWeatherResponse;
}

let weatherCache: WeatherCacheEntry | null = null;
const WEATHER_TTL_MS = 10 * 60 * 1000;

// In-memory live display registry (displays auto-expire after 90s without heartbeat)
const displayRegistry = new Map<
  string,
  Omit<KioskDisplaySurface, "online"> & { lastSeenMs: number }
>();
const DISPLAY_ONLINE_TTL_MS = 90 * 1000;

// Maps opaque media item IDs -> validated absolute local paths
const mediaPathMap = new Map<string, string>();

const heartbeatSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(64),
  width: z.number().int().min(1).max(16384),
  height: z.number().int().min(1).max(16384),
  activeCard: z.enum(KIOSK_CARD_TYPES),
});

async function readKioskConfig(): Promise<KioskConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    return sanitizeKioskConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_KIOSK_CONFIG;
  }
}

async function writeKioskConfig(config: KioskConfig): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  const tmpPath = `${CONFIG_PATH}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(config, null, 2), "utf-8");
  await fs.rename(tmpPath, CONFIG_PATH);
}

function resolveMediaDirectories(config: KioskConfig): string[] {
  const home = os.homedir();
  const candidates =
    config.localMediaPaths.length > 0
      ? config.localMediaPaths.map((p) =>
          p.startsWith("~/") ? path.join(home, p.slice(2)) : path.resolve(p),
        )
      : [
          path.join(home, "Pictures"),
          path.join(home, "Videos"),
          path.join(home, "Music"),
        ];
  return Array.from(new Set(candidates));
}

function classifyMediaKind(ext: string): "image" | "video" | "audio" | null {
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return null;
}

async function scanLocalMedia(
  config: KioskConfig,
  limit = 60,
): Promise<{ items: KioskLocalMediaItem[]; scannedFolders: string[] }> {
  const dirs = resolveMediaDirectories(config);
  const items: KioskLocalMediaItem[] = [];
  const scannedFolders: string[] = [];

  for (const dir of dirs) {
    if (items.length >= limit) break;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
      scannedFolders.push(dir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (items.length >= limit) break;
      if (!entry.isFile() || entry.name.startsWith(".")) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const kind = classifyMediaKind(ext);
      if (!kind) continue;

      const fullPath = path.join(dir, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        const id = crypto
          .createHash("sha256")
          .update(fullPath)
          .digest("hex")
          .slice(0, 16);
        mediaPathMap.set(id, fullPath);
        items.push({
          id,
          name: entry.name,
          kind,
          folder: path.basename(dir),
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          url: `/api/kiosk/media/file/${id}`,
        });
      } catch {
        // Ignore unreadable files
      }
    }
  }

  items.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return { items, scannedFolders };
}

router.get("/config", async (_req: Request, res: Response) => {
  const config = await readKioskConfig();
  res.json(config);
});

router.put("/config", async (req: Request, res: Response) => {
  const parsed = kioskConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid kiosk configuration",
      details: parsed.error.flatten(),
    });
    return;
  }

  await writeKioskConfig(parsed.data);
  weatherCache = null;
  res.json(parsed.data);
});

router.post("/displays/heartbeat", (req: Request, res: Response) => {
  const parsed = heartbeatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid display heartbeat" });
    return;
  }

  const now = Date.now();
  displayRegistry.set(parsed.data.id, {
    ...parsed.data,
    lastSeenAt: new Date(now).toISOString(),
    lastSeenMs: now,
  });

  res.json({ ok: true, id: parsed.data.id });
});

router.get("/displays", (_req: Request, res: Response) => {
  const now = Date.now();
  const surfaces: KioskDisplaySurface[] = [];
  for (const [, entry] of displayRegistry.entries()) {
    const online = now - entry.lastSeenMs <= DISPLAY_ONLINE_TTL_MS;
    surfaces.push({
      id: entry.id,
      label: entry.label,
      width: entry.width,
      height: entry.height,
      activeCard: entry.activeCard,
      lastSeenAt: entry.lastSeenAt,
      online,
    });
  }
  surfaces.sort((a, b) => Number(b.online) - Number(a.online));
  res.json({ displays: surfaces });
});

router.get("/media", async (_req: Request, res: Response) => {
  const config = await readKioskConfig();
  const result = await scanLocalMedia(config);
  res.json(result);
});

router.get("/media/file/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  if (!/^[a-f0-9]{16}$/.test(id)) {
    res.status(400).json({ error: "Invalid media id" });
    return;
  }

  let filePath = mediaPathMap.get(id);
  if (!filePath) {
    const config = await readKioskConfig();
    await scanLocalMedia(config);
    filePath = mediaPathMap.get(id);
  }
  if (!filePath) {
    res.status(404).json({ error: "Media file not found" });
    return;
  }

  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: "Unable to read media file" });
    }
  });
});

router.get("/weather", async (req: Request, res: Response) => {
  const config = await readKioskConfig();
  const lat = Number.isFinite(Number(req.query.lat))
    ? Number(req.query.lat)
    : config.latitude;
  const lon = Number.isFinite(Number(req.query.lon))
    ? Number(req.query.lon)
    : config.longitude;
  const locationName =
    typeof req.query.location === "string" && req.query.location.trim()
      ? req.query.location.trim()
      : config.locationName;

  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (
    weatherCache &&
    weatherCache.key === cacheKey &&
    weatherCache.expiresAt > Date.now()
  ) {
    res.json(weatherCache.payload);
    return;
  }

  const headers = {
    "User-Agent": NWS_USER_AGENT,
    Accept: "application/geo+json",
  };

  try {
    const pointUrl = `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`;
    const alertsUrl = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`;

    const [pointRes, alertsRes] = await Promise.all([
      fetch(pointUrl, { headers, signal: AbortSignal.timeout(7000) }),
      fetch(alertsUrl, { headers, signal: AbortSignal.timeout(7000) }).catch(
        () => null,
      ),
    ]);

    let periods: KioskWeatherPeriod[] = [];
    if (pointRes.ok) {
      const pointData = (await pointRes.json()) as {
        properties?: { forecast?: string };
      };
      const forecastUrl = pointData.properties?.forecast;
      if (forecastUrl) {
        const forecastRes = await fetch(forecastUrl, {
          headers,
          signal: AbortSignal.timeout(7000),
        });
        if (forecastRes.ok) {
          const forecastData = (await forecastRes.json()) as {
            properties?: { periods?: KioskWeatherPeriod[] };
          };
          periods = (forecastData.properties?.periods || [])
            .slice(0, 5)
            .map((p) => ({
              name: p.name,
              temperature: p.temperature,
              temperatureUnit: p.temperatureUnit,
              windSpeed: p.windSpeed,
              windDirection: p.windDirection,
              shortForecast: p.shortForecast,
            }));
        }
      }
    }

    let alerts: KioskWeatherAlert[] = [];
    if (alertsRes && alertsRes.ok) {
      const alertData = (await alertsRes.json()) as {
        features?: Array<{
          id?: string;
          properties?: {
            event?: string;
            severity?: string;
            headline?: string;
            ends?: string | null;
          };
        }>;
      };
      alerts = (alertData.features || []).slice(0, 4).map((f, idx) => ({
        id: f.id || `alert-${idx}`,
        event: f.properties?.event || "Weather Advisory",
        severity: f.properties?.severity || "Moderate",
        headline: f.properties?.headline || f.properties?.event || "Active Alert",
        ends: f.properties?.ends ?? null,
      }));
    }

    const payload: KioskWeatherResponse = {
      locationName,
      fetchedAt: new Date().toISOString(),
      current: periods[0] || null,
      upcoming: periods.slice(1, 5),
      alerts,
    };

    weatherCache = {
      key: cacheKey,
      expiresAt: Date.now() + WEATHER_TTL_MS,
      payload,
    };

    res.json(payload);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Weather service unavailable";
    res.json({
      locationName,
      fetchedAt: new Date().toISOString(),
      current: null,
      upcoming: [],
      alerts: [],
      error: message,
    } satisfies KioskWeatherResponse);
  }
});

export default router;
