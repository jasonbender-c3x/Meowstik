/**
 * Opt-in Auto-Idle Kiosk Screensaver Hook
 *
 * Reads the user's kiosk idle timeout preference (0 = disabled by default)
 * and transitions smoothly into /kiosk when the display sits idle.
 */

import { useEffect } from "react";
import { useLocation } from "wouter";

const IDLE_STORAGE_KEY = "meowstik-kiosk-idle-minutes";

export function readIdleKioskMinutes(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = Number(localStorage.getItem(IDLE_STORAGE_KEY) || "0");
    return Number.isFinite(raw) && raw > 0 ? Math.min(120, Math.floor(raw)) : 0;
  } catch {
    return 0;
  }
}

export function saveIdleKioskMinutes(minutes: number): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(IDLE_STORAGE_KEY, String(Math.max(0, Math.floor(minutes))));
    window.dispatchEvent(new Event("meowstik-kiosk-idle-updated"));
  } catch {
    // ignore storage errors
  }
}

export function useIdleKioskScreensaver(): void {
  const [location, setLocation] = useLocation();

  useEffect(() => {
    if (
      location === "/kiosk" ||
      location === "/login" ||
      location === "/landing"
    ) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;

    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      const minutes = readIdleKioskMinutes();
      if (minutes <= 0) return;
      timer = setTimeout(() => {
        setLocation("/kiosk");
      }, minutes * 60 * 1000);
    };

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "pointermove",
      "keydown",
      "wheel",
      "touchstart",
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    window.addEventListener("meowstik-kiosk-idle-updated", resetTimer);
    resetTimer();

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      window.removeEventListener("meowstik-kiosk-idle-updated", resetTimer);
    };
  }, [location, setLocation]);
}
