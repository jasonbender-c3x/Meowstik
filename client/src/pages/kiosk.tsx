/**
 * Meowstik Ad-Free Ambient Kiosk Mode (/kiosk)
 *
 * Modular, template-driven smart-display & screensaver framework designed for
 * touchscreen kiosks (kiosk, kiosk-2), desktop monitors, and living-room TVs:
 *   - Pluggable rotatable page templates:
 *       1. Clock & Live NWS Weather + Wind/Storm Advisories (zero ads, zero API keys)
 *       2. Curated YouTube Viewing Cards + Privacy-Enhanced Player
 *       3. Local Media Files Browser & Viewer (images, video, audio from your folders)
 *       4. Reminders & Tasks Snapshot
 *       5. Live Dynamic Display Surfaces Registry (adapts as machines power on/off)
 *   - Auto-rotates cleanly, pauses while watching media, wakes to Chat in one tap
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudSun,
  Film,
  Image as ImageIcon,
  ListChecks,
  Maximize2,
  Minimize2,
  Monitor,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  Shuffle,
  Trash2,
  Tv,
  Wind,
  X,
} from "lucide-react";
import {
  DEFAULT_KIOSK_CONFIG,
  type KioskCardType,
  type KioskConfig,
  type KioskDisplaySurface,
  type KioskLocalMediaItem,
  type KioskWeatherResponse,
  extractYouTubeVideoId,
  getNextEnabledCardIndex,
} from "@shared/kiosk";
import { saveIdleKioskMinutes } from "@/hooks/use-idle-kiosk";

interface TodoSummaryItem {
  id: string;
  title: string;
  completed?: boolean;
  priority?: string;
}

const DISPLAY_ID_KEY = "meowstik-kiosk-display-id";

function getOrCreateDisplayId(): string {
  if (typeof window === "undefined") return "display-ssr";
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get("display");
  if (explicit && explicit.trim()) return explicit.trim().slice(0, 64);

  try {
    const existing = localStorage.getItem(DISPLAY_ID_KEY);
    if (existing) return existing;
    const generated = `display-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DISPLAY_ID_KEY, generated);
    return generated;
  } catch {
    return "display-local";
  }
}

export default function KioskPage() {
  const [, setLocation] = useLocation();
  const displayIdRef = useRef<string>(getOrCreateDisplayId());

  const [config, setConfig] = useState<KioskConfig>(DEFAULT_KIOSK_CONFIG);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [isPlayingRotation, setIsPlayingRotation] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // Live data feeds
  const [weather, setWeather] = useState<KioskWeatherResponse | null>(null);
  const [mediaItems, setMediaItems] = useState<KioskLocalMediaItem[]>([]);
  const [scannedFolders, setScannedFolders] = useState<string[]>([]);
  const [selectedMediaIndex, setSelectedMediaIndex] = useState(0);
  const [selectedYouTubeIndex, setSelectedYouTubeIndex] = useState(0);
  const [displays, setDisplays] = useState<KioskDisplaySurface[]>([]);
  const [todos, setTodos] = useState<TodoSummaryItem[]>([]);

  // Settings form inputs
  const [newVideoUrl, setNewVideoUrl] = useState("");
  const [newVideoTitle, setNewVideoTitle] = useState("");
  const [newMediaFolder, setNewMediaFolder] = useState("");
  const [settingsError, setSettingsError] = useState("");

  // Live clock tick
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Load persisted kiosk config
  useEffect(() => {
    let cancelled = false;
    fetch("/api/kiosk/config", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: KioskConfig | null) => {
        if (!cancelled && data && Array.isArray(data.cards)) {
          setConfig(data);
          setIsPlayingRotation(data.autoRotate);
          saveIdleKioskMinutes(data.idleTimeoutMinutes);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch NWS weather (refreshes every 10 min)
  const refreshWeather = useCallback(() => {
    fetch("/api/kiosk/weather", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: KioskWeatherResponse | null) => {
        if (data) setWeather(data);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshWeather();
    const id = setInterval(refreshWeather, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, [refreshWeather]);

  // Fetch local media files
  const refreshMedia = useCallback(() => {
    fetch("/api/kiosk/media", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            items?: KioskLocalMediaItem[];
            scannedFolders?: string[];
          } | null,
        ) => {
          if (data?.items) {
            setMediaItems(data.items);
            setSelectedMediaIndex((prev) =>
              data.items!.length > 0 ? Math.min(prev, data.items!.length - 1) : 0,
            );
          }
          if (data?.scannedFolders) setScannedFolders(data.scannedFolders);
        },
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshMedia();
  }, [refreshMedia]);

  // Fetch todos for reminders card
  useEffect(() => {
    fetch("/api/todos", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        const list = Array.isArray(data)
          ? data
          : Array.isArray((data as { todos?: unknown[] })?.todos)
            ? (data as { todos: unknown[] }).todos
            : [];
        setTodos(
          list
            .filter(
              (item): item is TodoSummaryItem =>
                !!item && typeof (item as TodoSummaryItem).title === "string",
            )
            .filter((item) => !item.completed)
            .slice(0, 8),
        );
      })
      .catch(() => undefined);
  }, []);

  const currentCard = config.cards[activeCardIndex] || config.cards[0];
  const activeCardType: KioskCardType = currentCard?.type || "clock-weather";

  // Heartbeat this display surface & pull live fleet surfaces every 20s
  useEffect(() => {
    const sendHeartbeatAndFetch = () => {
      const label =
        new URLSearchParams(window.location.search).get("name") ||
        config.displayLabel ||
        displayIdRef.current;
      fetch("/api/kiosk/displays/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: displayIdRef.current,
          label,
          width: window.innerWidth,
          height: window.innerHeight,
          activeCard: activeCardType,
        }),
      })
        .then(() => fetch("/api/kiosk/displays", { credentials: "include" }))
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { displays?: KioskDisplaySurface[] } | null) => {
          if (data?.displays) setDisplays(data.displays);
        })
        .catch(() => undefined);
    };

    sendHeartbeatAndFetch();
    const id = setInterval(sendHeartbeatAndFetch, 20_000);
    return () => clearInterval(id);
  }, [activeCardType, config.displayLabel]);

  // Automatic card template rotation
  const stepCard = useCallback(
    (direction: 1 | -1) => {
      setActiveCardIndex((prev) => {
        const next = getNextEnabledCardIndex(config.cards, prev, direction);
        return next === -1 ? prev : next;
      });
    },
    [config.cards],
  );

  useEffect(() => {
    if (!isPlayingRotation || showSettings) return;
    const durationMs = Math.max(5, currentCard?.durationSeconds || 30) * 1000;
    const id = setTimeout(() => stepCard(1), durationMs);
    return () => clearTimeout(id);
  }, [isPlayingRotation, showSettings, activeCardIndex, currentCard, stepCard]);

  // Keyboard navigation (Left/Right arrows, Space pause, Escape exit settings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSettings) {
        if (e.key === "Escape") setShowSettings(false);
        return;
      }
      if (e.key === "ArrowRight") stepCard(1);
      else if (e.key === "ArrowLeft") stepCard(-1);
      else if (e.key === " ") {
        e.preventDefault();
        setIsPlayingRotation((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSettings, stepCard]);

  // Persist config updates
  const persistConfig = async (next: KioskConfig) => {
    setConfig(next);
    saveIdleKioskMinutes(next.idleTimeoutMinutes);
    try {
      await fetch("/api/kiosk/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(next),
      });
    } catch {
      // Keep local state even if offline
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Ignore fullscreen rejection
    }
  };

  const addYouTubeItem = () => {
    const videoId = extractYouTubeVideoId(newVideoUrl);
    if (!videoId) {
      setSettingsError("Paste a valid YouTube URL or 11-character video ID.");
      return;
    }
    setSettingsError("");
    const next: KioskConfig = {
      ...config,
      youtubeQueue: [
        ...config.youtubeQueue,
        {
          id: `yt-${Date.now()}`,
          title: newVideoTitle.trim() || `YouTube (${videoId})`,
          videoId,
          category: "Saved",
        },
      ],
    };
    setNewVideoUrl("");
    setNewVideoTitle("");
    void persistConfig(next);
  };

  const removeYouTubeItem = (id: string) => {
    const nextQueue = config.youtubeQueue.filter((item) => item.id !== id);
    setSelectedYouTubeIndex((prev) =>
      nextQueue.length > 0 ? Math.min(prev, nextQueue.length - 1) : 0,
    );
    void persistConfig({ ...config, youtubeQueue: nextQueue });
  };

  const addMediaFolder = () => {
    const trimmed = newMediaFolder.trim();
    if (!trimmed) return;
    if (config.localMediaPaths.includes(trimmed)) {
      setNewMediaFolder("");
      return;
    }
    const next: KioskConfig = {
      ...config,
      localMediaPaths: [...config.localMediaPaths, trimmed],
    };
    setNewMediaFolder("");
    void persistConfig(next).then(() => refreshMedia());
  };

  const formattedTime = useMemo(
    () =>
      now.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      }),
    [now],
  );
  const formattedDate = useMemo(
    () =>
      now.toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric",
      }),
    [now],
  );

  const activeYouTube = config.youtubeQueue[selectedYouTubeIndex];
  const activeMedia = mediaItems[selectedMediaIndex];

  return (
    <div
      data-testid="kiosk-ambient-root"
      className="flex min-h-screen flex-col bg-slate-950 text-slate-100 select-none"
    >
      {/* Top Ambient Chrome */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-900/70 px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setLocation("/")}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-800/80 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Chat
          </button>
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold tracking-tight text-cyan-300">
              {formattedTime}
            </span>
            <span className="hidden text-sm text-slate-400 sm:inline">
              {formattedDate}
            </span>
          </div>
          {weather?.current && (
            <span className="hidden items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-800/70 px-3 py-1 text-xs font-medium text-slate-200 md:inline-flex">
              <CloudSun className="h-3.5 w-3.5 text-amber-400" />
              {weather.locationName}: {weather.current.temperature}°
              {weather.current.temperatureUnit} · {weather.current.windSpeed}
            </span>
          )}
        </div>

        {/* Template Selector Pills */}
        <nav
          aria-label="Kiosk templates"
          className="flex flex-wrap items-center gap-1.5"
        >
          {config.cards.map((card, idx) =>
            card.enabled ? (
              <button
                key={card.type}
                type="button"
                onClick={() => setActiveCardIndex(idx)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  idx === activeCardIndex
                    ? "bg-cyan-500 text-slate-950 shadow-sm"
                    : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {card.label}
              </button>
            ) : null,
          )}
        </nav>

        {/* Playback & Display Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => stepCard(-1)}
            aria-label="Previous card"
            className="rounded-lg border border-slate-700/80 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlayingRotation((v) => !v)}
            aria-label={isPlayingRotation ? "Pause rotation" : "Resume rotation"}
            className="rounded-lg border border-slate-700/80 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700"
          >
            {isPlayingRotation ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => stepCard(1)}
            aria-label="Next card"
            className="rounded-lg border border-slate-700/80 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle fullscreen"
            className="rounded-lg border border-slate-700/80 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            aria-label="Kiosk settings"
            className="rounded-lg border border-slate-700/80 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700"
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Active Weather Alert Banner (zero ads, NWS alerts only) */}
      {weather && weather.alerts.length > 0 && (
        <div className="flex items-center gap-2 border-b border-amber-500/40 bg-amber-950/60 px-6 py-2 text-sm text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span className="font-semibold">{weather.alerts[0].event}:</span>
          <span className="truncate">{weather.alerts[0].headline}</span>
        </div>
      )}

      {/* Main Template Stage */}
      <main className="flex flex-1 flex-col justify-center p-6 lg:p-10">
        {activeCardType === "clock-weather" && (
          <section className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-5">
            <div className="flex flex-col justify-center rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-8 lg:col-span-3">
              <div className="flex items-center gap-2 text-sm font-medium uppercase tracking-widest text-cyan-400">
                <Clock className="h-4 w-4" />
                {weather?.locationName || config.locationName}
              </div>
              <div className="mt-3 text-6xl font-extrabold tracking-tight text-white sm:text-8xl">
                {formattedTime}
              </div>
              <div className="mt-2 text-2xl font-light text-slate-300">
                {formattedDate}
              </div>
              {weather?.current && (
                <div className="mt-6 flex flex-wrap items-center gap-4 text-slate-200">
                  <span className="text-4xl font-semibold text-amber-300">
                    {weather.current.temperature}°{weather.current.temperatureUnit}
                  </span>
                  <span className="text-lg text-slate-300">
                    {weather.current.shortForecast}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-sm text-cyan-300">
                    <Wind className="h-4 w-4" />
                    {weather.current.windDirection} {weather.current.windSpeed}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-6 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                  NWS Forecast (Ad-Free)
                </h2>
                <button
                  type="button"
                  onClick={refreshWeather}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  title="Refresh weather"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
              {weather?.upcoming.length ? (
                <div className="space-y-2.5">
                  {weather.upcoming.map((period) => (
                    <div
                      key={period.name}
                      className="flex items-center justify-between rounded-2xl border border-slate-800/80 bg-slate-950/60 px-4 py-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-100">
                          {period.name}
                        </div>
                        <div className="text-xs text-slate-400">
                          {period.shortForecast}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-bold text-amber-300">
                          {period.temperature}°{period.temperatureUnit}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {period.windSpeed}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-400">
                  {weather?.error || "Loading National Weather Service forecast…"}
                </p>
              )}
            </div>
          </section>
        )}

        {activeCardType === "youtube" && (
          <section className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-3">
            <div className="flex flex-col overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 lg:col-span-2">
              {activeYouTube ? (
                <>
                  <div className="aspect-video w-full bg-black">
                    <iframe
                      title={activeYouTube.title}
                      src={`https://www.youtube-nocookie.com/embed/${activeYouTube.videoId}?rel=0&modestbranding=1`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="h-full w-full border-0"
                    />
                  </div>
                  <div className="flex items-center justify-between px-5 py-3.5">
                    <div>
                      <div className="text-base font-semibold text-slate-100">
                        {activeYouTube.title}
                      </div>
                      <div className="text-xs text-slate-400">
                        Privacy-enhanced embed · ID: {activeYouTube.videoId}
                      </div>
                    </div>
                    <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-cyan-300">
                      {activeYouTube.category}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex h-80 flex-col items-center justify-center p-8 text-center text-slate-400">
                  <Tv className="mb-3 h-10 w-10 text-slate-600" />
                  <p>No YouTube items saved yet. Open Settings to add channels or videos.</p>
                </div>
              )}
            </div>

            <div className="flex flex-col rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                  Suggested Viewing Cards
                </h2>
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              <div className="space-y-2.5 overflow-y-auto">
                {config.youtubeQueue.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedYouTubeIndex(idx);
                      setIsPlayingRotation(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${
                      idx === selectedYouTubeIndex
                        ? "border-cyan-400/70 bg-cyan-950/40"
                        : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                    }`}
                  >
                    <img
                      src={`https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`}
                      alt={item.title}
                      className="h-14 w-24 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-100">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {item.category}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {activeCardType === "local-media" && (
          <section className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-3">
            <div className="flex flex-col overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 lg:col-span-2">
              {activeMedia ? (
                <>
                  <div className="flex min-h-[340px] flex-1 items-center justify-center bg-black/80 p-4">
                    {activeMedia.kind === "image" && (
                      <img
                        src={activeMedia.url}
                        alt={activeMedia.name}
                        className="max-h-[58vh] w-auto rounded-xl object-contain"
                      />
                    )}
                    {activeMedia.kind === "video" && (
                      <video
                        key={activeMedia.id}
                        src={activeMedia.url}
                        controls
                        className="max-h-[58vh] w-full rounded-xl"
                      >
                        <track kind="captions" />
                      </video>
                    )}
                    {activeMedia.kind === "audio" && (
                      <div className="flex flex-col items-center gap-4 p-8">
                        <Music className="h-16 w-16 text-cyan-400" />
                        <div className="text-lg font-semibold text-slate-100">
                          {activeMedia.name}
                        </div>
                        <audio key={activeMedia.id} src={activeMedia.url} controls>
                          <track kind="captions" />
                        </audio>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-100">
                        {activeMedia.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        {activeMedia.folder} · {activeMedia.kind.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMediaIndex(
                            (prev) =>
                              (prev - 1 + mediaItems.length) % mediaItems.length,
                          )
                        }
                        className="rounded-lg bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
                        aria-label="Previous media item"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMediaIndex(
                            Math.floor(Math.random() * mediaItems.length),
                          )
                        }
                        className="rounded-lg bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
                        aria-label="Shuffle media"
                      >
                        <Shuffle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMediaIndex((prev) => (prev + 1) % mediaItems.length)
                        }
                        className="rounded-lg bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
                        aria-label="Next media item"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex h-80 flex-col items-center justify-center p-8 text-center text-slate-400">
                  <ImageIcon className="mb-3 h-10 w-10 text-slate-600" />
                  <p className="text-base font-medium text-slate-200">
                    No local media files found yet
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-400">
                    Scanned: {scannedFolders.join(", ") || "~/Pictures, ~/Videos, ~/Music"}.
                    Open Settings to point this card at any local or DriveClone media folder.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                  Your Media Library ({mediaItems.length})
                </h2>
                <button
                  type="button"
                  onClick={refreshMedia}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  title="Rescan local media"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[420px] space-y-2 overflow-y-auto">
                {mediaItems.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedMediaIndex(idx);
                      setIsPlayingRotation(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition ${
                      idx === selectedMediaIndex
                        ? "border-cyan-400/70 bg-cyan-950/40 text-cyan-100"
                        : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    {item.kind === "image" ? (
                      <ImageIcon className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : item.kind === "video" ? (
                      <Film className="h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <Music className="h-4 w-4 shrink-0 text-violet-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.folder}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {activeCardType === "reminders" && (
          <section className="mx-auto w-full max-w-4xl rounded-3xl border border-slate-800 bg-slate-900/70 p-8">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-cyan-300">
                <ListChecks className="h-5 w-5" />
                <h2 className="text-xl font-bold text-white">
                  Active Reminders &amp; Tasks
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLocation("/todos")}
                className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Manage Tasks
              </button>
            </div>
            {todos.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {todos.map((todo) => (
                  <div
                    key={todo.id}
                    className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4"
                  >
                    <div className="text-base font-medium text-slate-100">
                      {todo.title}
                    </div>
                    {todo.priority && (
                      <span className="mt-2 inline-block rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium uppercase text-amber-300">
                        {todo.priority}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-400">
                All clear — no pending reminders right now.
              </p>
            )}
          </section>
        )}

        {activeCardType === "fleet" && (
          <section className="mx-auto w-full max-w-5xl rounded-3xl border border-slate-800 bg-slate-900/70 p-8">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-cyan-300">
                <Monitor className="h-5 w-5" />
                <h2 className="text-xl font-bold text-white">
                  Active Display Surfaces
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                Auto-discovered as screens open /kiosk (e.g. /kiosk?display=kiosk-2&amp;name=HP+22+Kiosk)
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {displays.map((surface) => (
                <div
                  key={surface.id}
                  className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-100">
                      {surface.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        surface.online
                          ? "bg-emerald-950/80 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          surface.online ? "bg-emerald-400" : "bg-slate-500"
                        }`}
                      />
                      {surface.online ? "Online" : "Offline"}
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-xs text-slate-400">
                    {surface.width}×{surface.height} · ID: {surface.id}
                  </div>
                  <div className="mt-1 text-xs text-cyan-300">
                    Showing: {surface.activeCard}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Settings Drawer */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-slate-800 bg-slate-950 p-6 text-slate-100 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold">Ambient Kiosk Settings</h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-6 text-sm">
              {/* Auto-idle screensaver timeout */}
              <div>
                <label
                  htmlFor="kiosk-idle-timeout"
                  className="block font-medium text-slate-200"
                >
                  Auto-Idle Screensaver Timeout (minutes, 0 = manual only)
                </label>
                <input
                  id="kiosk-idle-timeout"
                  type="number"
                  min={0}
                  max={120}
                  value={config.idleTimeoutMinutes}
                  onChange={(e) =>
                    void persistConfig({
                      ...config,
                      idleTimeoutMinutes: Math.max(
                        0,
                        Math.min(120, Number(e.target.value) || 0),
                      ),
                    })
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
                />
              </div>

              {/* Template toggles */}
              <div>
                <div className="mb-2 font-medium text-slate-200">
                  Rotating Page Templates
                </div>
                <div className="space-y-2">
                  {config.cards.map((card, idx) => (
                    <label
                      key={card.type}
                      className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2"
                    >
                      <span>{card.label}</span>
                      <input
                        type="checkbox"
                        checked={card.enabled}
                        onChange={(e) => {
                          const nextCards = config.cards.map((c, i) =>
                            i === idx ? { ...c, enabled: e.target.checked } : c,
                          );
                          void persistConfig({ ...config, cards: nextCards });
                        }}
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Add YouTube item */}
              <div>
                <div className="mb-2 font-medium text-slate-200">
                  Curated YouTube Cards
                </div>
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="YouTube URL or video ID"
                    value={newVideoUrl}
                    onChange={(e) => setNewVideoUrl(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Card title (optional)"
                      value={newVideoTitle}
                      onChange={(e) => setNewVideoTitle(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={addYouTubeItem}
                      className="rounded-xl bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                    >
                      Add
                    </button>
                  </div>
                  {settingsError && (
                    <p className="text-xs text-rose-400">{settingsError}</p>
                  )}
                  <div className="space-y-1.5 pt-1">
                    {config.youtubeQueue.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate">{item.title}</span>
                        <button
                          type="button"
                          onClick={() => removeYouTubeItem(item.id)}
                          className="ml-2 text-slate-400 hover:text-rose-400"
                          aria-label={`Remove ${item.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Local Media Folders */}
              <div>
                <div className="mb-2 font-medium text-slate-200">
                  Local Media Folders
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="~/Pictures or /home/runner/DriveClone"
                    value={newMediaFolder}
                    onChange={(e) => setNewMediaFolder(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={addMediaFolder}
                    className="rounded-xl bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                  >
                    Add
                  </button>
                </div>
                {config.localMediaPaths.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {config.localMediaPaths.map((dir) => (
                      <div
                        key={dir}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 font-mono text-xs"
                      >
                        <span className="truncate">{dir}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void persistConfig({
                              ...config,
                              localMediaPaths: config.localMediaPaths.filter(
                                (p) => p !== dir,
                              ),
                            }).then(() => refreshMedia())
                          }
                          className="ml-2 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
