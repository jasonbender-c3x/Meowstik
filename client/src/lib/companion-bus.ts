/**
 * Global Companion State Bus (#253)
 *
 * Decouples avatar rendering from TTS, chat streaming, and voice hooks.
 * High-frequency lip-sync frames use a dedicated listener set so 60fps
 * mouth animation never triggers expensive React re-renders outside the avatar.
 */

import { useEffect, useState } from "react";
import {
  type CompanionActivityEntry,
  type CompanionLipSyncMetrics,
  type CompanionMode,
  type CompanionStateSnapshot,
  resolveCompanionActivity,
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

  private activities = new Map<string, CompanionActivityEntry>();
  private stateListeners = new Set<StateListener>();
  private lipSyncListeners = new Set<LipSyncListener>();
  private voiceToggleHandler: (() => void) | null = null;

  getSnapshot(): CompanionStateSnapshot {
    return this.state;
  }

  getLipSync(): CompanionLipSyncMetrics {
    return this.state.lipSync;
  }

  setActivity(source: string, mode: CompanionMode | null, subtitle?: string) {
    if (mode === null || mode === "idle") {
      this.clearActivity(source, subtitle);
      return;
    }
    this.activities.set(source, {
      mode,
      subtitle,
      updatedAt: Date.now(),
    });
    this.recomputeMode();
  }

  clearActivity(source: string, idleSubtitle?: string) {
    const hadSource = this.activities.delete(source);
    if (!hadSource && idleSubtitle === undefined) return;
    this.recomputeMode(idleSubtitle);
  }

  setMode(mode: CompanionMode, subtitle?: string) {
    if (mode === "idle") {
      this.activities.delete("manual");
      this.recomputeMode(subtitle);
      return;
    }
    this.setActivity("manual", mode, subtitle);
  }

  private recomputeMode(idleSubtitle?: string) {
    const resolved = resolveCompanionActivity(this.activities.values());
    const nextMode = resolved.mode;
    const nextSubtitle =
      nextMode === "idle" && idleSubtitle !== undefined
        ? idleSubtitle
        : resolved.subtitle;
    if (this.state.mode === nextMode && this.state.subtitle === nextSubtitle) {
      return;
    }
    this.state = {
      ...this.state,
      mode: nextMode,
      subtitle: nextSubtitle,
      lipSync: nextMode === "speaking" ? this.state.lipSync : { ...SILENT_LIP_SYNC },
      updatedAt: Date.now(),
    };
    this.emitState();
    if (nextMode !== "speaking") {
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

  registerVoiceToggle(handler: () => void): () => void {
    this.voiceToggleHandler = handler;
    return () => {
      if (this.voiceToggleHandler === handler) {
        this.voiceToggleHandler = null;
      }
    };
  }

  requestVoiceToggle(): boolean {
    if (!this.voiceToggleHandler) return false;
    this.voiceToggleHandler();
    return true;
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
