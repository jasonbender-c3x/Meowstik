/**
 * Global Companion State Bus (#253)
 *
 * Decouples avatar rendering from TTS, chat streaming, and voice hooks.
 * High-frequency lip-sync frames use a dedicated listener set so 60fps
 * mouth animation never triggers expensive React re-renders outside the avatar.
 */

import { useEffect, useState } from "react";
import {
  type CompanionLipSyncMetrics,
  type CompanionMode,
  type CompanionStateSnapshot,
  SILENT_LIP_SYNC,
} from "@shared/companion-protocol";

type StateListener = (state: CompanionStateSnapshot) => void;
type LipSyncListener = (metrics: CompanionLipSyncMetrics) => void;

const SHARE_TAB_STORAGE_KEY = "meowstik-companion-share-tab";

function readInitialShareTab(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(SHARE_TAB_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

class CompanionBus {
  private state: CompanionStateSnapshot = {
    mode: "idle",
    lipSync: { ...SILENT_LIP_SYNC },
    shareActiveTab: readInitialShareTab(),
    subtitle: "",
    updatedAt: Date.now(),
  };

  private stateListeners = new Set<StateListener>();
  private lipSyncListeners = new Set<LipSyncListener>();

  getSnapshot(): CompanionStateSnapshot {
    return this.state;
  }

  getLipSync(): CompanionLipSyncMetrics {
    return this.state.lipSync;
  }

  setMode(mode: CompanionMode, subtitle?: string) {
    const nextSubtitle = subtitle !== undefined ? subtitle : this.state.subtitle;
    if (this.state.mode === mode && this.state.subtitle === nextSubtitle) {
      return;
    }
    this.state = {
      ...this.state,
      mode,
      subtitle: nextSubtitle,
      lipSync: mode === "speaking" ? this.state.lipSync : { ...SILENT_LIP_SYNC },
      updatedAt: Date.now(),
    };
    this.emitState();
    if (mode !== "speaking") {
      this.emitLipSync(this.state.lipSync);
    }
  }

  setSubtitle(subtitle: string) {
    if (this.state.subtitle === subtitle) return;
    this.state = {
      ...this.state,
      subtitle,
      updatedAt: Date.now(),
    };
    this.emitState();
  }

  setShareActiveTab(enabled: boolean) {
    if (this.state.shareActiveTab === enabled) return;
    this.state = {
      ...this.state,
      shareActiveTab: enabled,
      updatedAt: Date.now(),
    };
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(SHARE_TAB_STORAGE_KEY, String(enabled));
      } catch {
        // Ignore storage quota / private mode failures
      }
    }
    this.emitState();
  }

  setLipSync(metrics: CompanionLipSyncMetrics) {
    this.state = {
      ...this.state,
      lipSync: metrics,
      updatedAt: Date.now(),
    };
    this.emitLipSync(metrics);
  }

  resetLipSync() {
    this.setLipSync({ ...SILENT_LIP_SYNC });
  }

  subscribeState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  subscribeLipSync(listener: LipSyncListener): () => void {
    this.lipSyncListeners.add(listener);
    return () => {
      this.lipSyncListeners.delete(listener);
    };
  }

  private emitState() {
    const snapshot = this.state;
    this.stateListeners.forEach((listener) => listener(snapshot));
  }

  private emitLipSync(metrics: CompanionLipSyncMetrics) {
    this.lipSyncListeners.forEach((listener) => listener(metrics));
  }
}

export const companionBus = new CompanionBus();

export function useCompanionState(): CompanionStateSnapshot {
  const [snapshot, setSnapshot] = useState<CompanionStateSnapshot>(() =>
    companionBus.getSnapshot(),
  );

  useEffect(() => {
    setSnapshot(companionBus.getSnapshot());
    return companionBus.subscribeState(setSnapshot);
  }, []);

  return snapshot;
}

export function useCompanionLipSync(): CompanionLipSyncMetrics {
  const [metrics, setMetrics] = useState<CompanionLipSyncMetrics>(() =>
    companionBus.getLipSync(),
  );

  useEffect(() => {
    setMetrics(companionBus.getLipSync());
    return companionBus.subscribeLipSync(setMetrics);
  }, []);

  return metrics;
}
