/**
 * Draggable Animated Floating Cat Companion Widget (#253)
 *
 * Mounts globally in App.tsx as a non-intrusive draggable orb in the corner
 * that expands into a live lip-synced cat companion card with:
 *   - Real-time TTS lip-sync & mood reactions
 *   - Instant barge-in Stop + Mute controls
 *   - Explicit gated "Share Active Tab" context toggle
 *   - Interactive Voice/Expression preview + direct Live Mode launcher
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  Eye,
  EyeOff,
  Mic,
  Minimize2,
  Radio,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  type CompanionMode,
  synthesizeSpeechCadence,
} from "@shared/companion-protocol";
import {
  companionBus,
  useCompanionLipSync,
  useCompanionState,
} from "@/lib/companion-bus";
import { startCompanionSync } from "@/lib/companion-ws";
import { useTTS } from "@/contexts/tts-context";
import { MeowstikCatAvatar } from "./MeowstikCatAvatar";

const POS_STORAGE_KEY = "meowstik-companion-pos";
const VIEW_STORAGE_KEY = "meowstik-companion-view";

type CompanionView = "orb" | "expanded" | "hidden";

interface Position {
  x: number;
  y: number;
}

const MODE_LABELS: Record<CompanionMode, string> = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  happy: "Purring",
  alert: "Attention",
};

function clampPosition(pos: Position, width: number, height: number): Position {
  if (typeof window === "undefined") return pos;
  const maxX = Math.max(12, window.innerWidth - width - 12);
  const maxY = Math.max(12, window.innerHeight - height - 12);
  return {
    x: Math.min(Math.max(12, pos.x), maxX),
    y: Math.min(Math.max(12, pos.y), maxY),
  };
}

function readInitialView(): CompanionView {
  if (typeof window === "undefined") return "orb";
  try {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY);
    if (saved === "orb" || saved === "expanded" || saved === "hidden") {
      return saved;
    }
  } catch {
    // ignore
  }
  return "orb";
}

function readInitialPos(): Position | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function FloatingCompanion() {
  const [location, setLocation] = useLocation();
  const companion = useCompanionState();
  const lipSync = useCompanionLipSync();
  const { isSpeaking, isMuted, toggleMuted, stopSpeaking, speak } = useTTS();

  const [view, setView] = useState<CompanionView>(readInitialView);
  const [position, setPosition] = useState<Position>(() => {
    const saved = readInitialPos();
    if (saved) return saved;
    if (typeof window !== "undefined") {
      return {
        x: Math.max(16, window.innerWidth - 96),
        y: Math.max(16, window.innerHeight - 104),
      };
    }
    return { x: 24, y: 24 };
  });

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const demoRafRef = useRef<number | null>(null);
  const demoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persist view mode
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      // ignore
    }
  }, [view]);

  // Keep companion inside viewport on resize or expand/collapse
  useEffect(() => {
    const width = view === "expanded" ? 296 : 72;
    const height = view === "expanded" ? 310 : 72;
    const keepInBounds = () => {
      setPosition((prev) => clampPosition(prev, width, height));
    };
    keepInBounds();
    window.addEventListener("resize", keepInBounds);
    return () => window.removeEventListener("resize", keepInBounds);
  }, [view]);

  // Clean up preview demo timers on unmount
  const stopDemo = useCallback(() => {
    if (demoRafRef.current !== null) {
      cancelAnimationFrame(demoRafRef.current);
      demoRafRef.current = null;
    }
    if (demoTimerRef.current !== null) {
      clearTimeout(demoTimerRef.current);
      demoTimerRef.current = null;
    }
  }, []);

  useEffect(() => stopDemo, [stopDemo]);

  // Hide on public auth/landing pages
  const isPublicRoute =
    location === "/login" ||
    location === "/landing" ||
    location === "/website" ||
    location === "/wiki" ||
    location === "/projects";

  // Sync live companion state & throttled lip-sync over /ws/companion across displays
  useEffect(() => {
    if (isPublicRoute) return;
    return startCompanionSync();
  }, [isPublicRoute]);

  if (isPublicRoute) {
    return null;
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    const width = view === "expanded" ? 296 : 72;
    const height = view === "expanded" ? 310 : 72;
    const next = clampPosition(
      { x: drag.originX + dx, y: drag.originY + dy },
      width,
      height,
    );
    setPosition(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(position));
    } catch {
      // ignore
    }
    if (!drag.moved && view === "orb") {
      setView("expanded");
    }
  };

  const runPreviewSpeak = () => {
    stopDemo();
    if (!isMuted) {
      void speak("Meow! Companion lip sync is online and ready whenever you are.");
    }
    // Also run a short guaranteed lip-sync animation if TTS is muted or unavailable
    const started = performance.now();
    companionBus.setMode("speaking", "Meow! Companion online.");
    const step = (now: number) => {
      const elapsed = now - started;
      if (elapsed > 2600) {
        demoRafRef.current = null;
        if (!isSpeaking) {
          companionBus.setMode("happy", "Ready!");
          demoTimerRef.current = setTimeout(() => {
            companionBus.setMode("idle", "");
          }, 1200);
        }
        return;
      }
      // If real audio analyser took over, let it drive instead of synthetic demo
      if (companionBus.getLipSync().source !== "analyser") {
        companionBus.setLipSync(synthesizeSpeechCadence(elapsed));
      }
      demoRafRef.current = requestAnimationFrame(step);
    };
    demoRafRef.current = requestAnimationFrame(step);
  };

  const handleTalkClick = () => {
    stopDemo();
    companionBus.clearActivity("manual");
    if (!companionBus.requestVoiceToggle()) {
      setLocation("/live");
    }
  };

  const activeMode: CompanionMode = isSpeaking ? "speaking" : companion.mode;

  // Docked edge tab when user hides the floating orb
  if (view === "hidden") {
    return (
      <button
        type="button"
        onClick={() => setView("orb")}
        title="Show Meowstik Cat Companion"
        aria-label="Show Meowstik Cat Companion"
        data-testid="floating-companion-restore"
        className="fixed bottom-4 right-0 z-50 flex items-center gap-1.5 rounded-l-full border border-r-0 border-slate-700/80 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 shadow-lg backdrop-blur-md transition hover:bg-slate-800"
      >
        <span aria-hidden="true">🐱</span>
        <span>Companion</span>
      </button>
    );
  }

  // Compact draggable floating orb
  if (view === "orb") {
    return (
      <div
        role="region"
        aria-label="Meowstik floating cat companion"
        data-testid="floating-companion-orb"
        style={{ left: position.x, top: position.y }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        title="Click to expand Meowstik Companion (drag to move)"
        className="fixed z-50 flex h-[72px] w-[72px] cursor-grab items-center justify-center rounded-full border border-slate-700/80 bg-slate-950/90 shadow-2xl backdrop-blur-md transition-shadow hover:shadow-cyan-500/20 active:cursor-grabbing"
      >
        <MeowstikCatAvatar mode={activeMode} lipSync={lipSync} size={64} />
        <span
          className={`pointer-events-none absolute -bottom-1 right-0 h-3.5 w-3.5 rounded-full border-2 border-slate-950 ${
            activeMode === "speaking"
              ? "bg-amber-400"
              : activeMode === "listening"
                ? "bg-cyan-400"
                : activeMode === "thinking"
                  ? "bg-violet-400"
                  : activeMode === "happy"
                    ? "bg-emerald-400"
                    : "bg-sky-400"
          }`}
        />
      </div>
    );
  }

  // Expanded floating companion card
  return (
    <aside
      aria-label="Meowstik Cat Companion"
      data-testid="floating-companion-card"
      style={{ left: position.x, top: position.y }}
      className="fixed z-50 w-[296px] overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl backdrop-blur-xl"
    >
      {/* Draggable header bar */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="flex cursor-grab items-center justify-between border-b border-slate-800/90 bg-slate-900/90 px-3.5 py-2.5 active:cursor-grabbing"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight text-slate-100">
            Meowstik
          </span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
            {MODE_LABELS[activeMode]}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView("orb")}
            title="Minimize to floating orb"
            aria-label="Minimize companion"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setView("hidden")}
            title="Hide companion"
            aria-label="Hide companion"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Avatar Stage */}
      <div className="flex flex-col items-center px-4 pt-3 pb-2">
        <button
          type="button"
          onClick={runPreviewSpeak}
          title="Click cat to test voice & lip-sync"
          className="rounded-full focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
        >
          <MeowstikCatAvatar mode={activeMode} lipSync={lipSync} size={118} />
        </button>

        {/* Live audio amplitude meter */}
        <div className="mt-1.5 flex h-1.5 w-36 overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-amber-400 transition-all duration-75"
            style={{
              width: `${Math.round(
                (activeMode === "speaking" ? Math.max(0.08, lipSync.mouthOpen) : 0) *
                  100,
              )}%`,
            }}
          />
        </div>

        <p className="mt-1.5 min-h-[16px] text-center text-[11px] text-slate-400">
          {companion.subtitle || "Drag header to move • click cat to test lip-sync"}
        </p>
      </div>

      {/* Primary Controls */}
      <div className="grid grid-cols-4 gap-1.5 px-3 pb-2.5">
        <button
          type="button"
          onClick={handleTalkClick}
          title={
            activeMode === "listening"
              ? "Stop listening and transcribe"
              : "Start real microphone voice input"
          }
          className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
            activeMode === "listening"
              ? "border-cyan-400/80 bg-cyan-950/60 text-cyan-200"
              : "border-slate-700/80 bg-slate-900 text-cyan-300 hover:border-cyan-500/60 hover:bg-slate-800"
          }`}
        >
          <Mic className="h-3.5 w-3.5" />
          {activeMode === "listening" ? "Done" : "Talk"}
        </button>

        <button
          type="button"
          onClick={() => setLocation("/live")}
          title="Open full-duplex Live Voice mode"
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1.5 text-xs font-medium text-sky-300 transition hover:border-sky-500/60 hover:bg-slate-800"
        >
          <Radio className="h-3.5 w-3.5" />
          Live
        </button>

        <button
          type="button"
          onClick={() => {
            stopDemo();
            companionBus.clearActivity("manual");
            stopSpeaking();
          }}
          disabled={!isSpeaking && activeMode !== "speaking"}
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1.5 text-xs font-medium text-rose-300 transition hover:border-rose-500/60 hover:bg-slate-800 disabled:opacity-40"
        >
          <Square className="h-3 w-3 fill-current" />
          Stop
        </button>

        <button
          type="button"
          onClick={toggleMuted}
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
        >
          {isMuted ? (
            <>
              <VolumeX className="h-3.5 w-3.5 text-slate-400" />
              Mute
            </>
          ) : (
            <>
              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
              Audio
            </>
          )}
        </button>
      </div>

      {/* Gated Active-Tab Context Toggle */}
      <div className="border-t border-slate-800/90 px-3 py-2">
        <button
          type="button"
          role="switch"
          aria-checked={companion.shareActiveTab}
          onClick={() => companionBus.setShareActiveTab(!companion.shareActiveTab)}
          className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs transition ${
            companion.shareActiveTab
              ? "border-emerald-500/60 bg-emerald-950/40 text-emerald-200"
              : "border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200"
          }`}
        >
          <span className="flex items-center gap-1.5 font-medium">
            {companion.shareActiveTab ? (
              <Eye className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-slate-500" />
            )}
            Share active tab context
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wide">
            {companion.shareActiveTab ? "On" : "Gated"}
          </span>
        </button>
      </div>

      {/* Automatic Live Activity Indicator (read-only) */}
      <div
        aria-live="polite"
        className="flex items-center justify-between gap-1 border-t border-slate-800/90 bg-slate-900/60 px-3 py-2"
      >
        <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              activeMode === "idle" ? "bg-slate-600" : "animate-pulse bg-cyan-400"
            }`}
          />
          Auto
        </span>
        <div className="flex gap-1">
          {(["idle", "listening", "thinking", "speaking"] as CompanionMode[]).map(
            (mode) => (
              <span
                key={mode}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium capitalize transition ${
                  activeMode === mode
                    ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50"
                    : "text-slate-500"
                }`}
              >
                {mode === "idle" ? "Ready" : mode}
              </span>
            ),
          )}
        </div>
      </div>
    </aside>
  );
}
