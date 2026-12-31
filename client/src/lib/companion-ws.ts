/**
 * Companion WebSocket Sync Client (/ws/companion) — Issue #253 Phase 2
 *
 * Publishes local companion activity & throttled lip-sync frames to the
 * Meowstik server and mirrors remote companion updates onto this display
 * (ideal for /kiosk screens, secondary monitors, and multi-tab setups).
 */

import {
  COMPANION_LIPSYNC_MIN_INTERVAL_MS,
  COMPANION_WS_PATH,
  parseCompanionWireMessage,
  type CompanionWireLipSyncMessage,
  type CompanionWireStateMessage,
} from "@shared/companion-protocol";
import { companionBus } from "./companion-bus";

function createClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `web-${crypto.randomUUID()}`;
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function resolveCompanionWsUrl(): string | null {
  if (typeof window === "undefined") return null;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${COMPANION_WS_PATH}`;
}

export function startCompanionSync(): () => void {
  if (typeof window === "undefined" || typeof WebSocket === "undefined") {
    return () => {};
  }

  const wsUrl = resolveCompanionWsUrl();
  if (!wsUrl) return () => {};

  const senderId = createClientId();
  const role: "web" | "kiosk" = window.location.pathname.startsWith("/kiosk")
    ? "kiosk"
    : "web";

  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectDelayMs = 1500;
  let applyingRemote = false;
  let lastLipSyncSentAt = 0;
  let lastSentMouthOpen = -1;
  let lastSentViseme = "";

  const sendPayload = (payload: object) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore transient send errors; socket close handler will reconnect
    }
  };

  const handleIncoming = (raw: string) => {
    const message = parseCompanionWireMessage(raw);
    if (!message || message.senderId === senderId) return;

    if (message.type === "companion:state") {
      applyingRemote = true;
      try {
        if (message.mode === "idle") {
          companionBus.clearActivity("remote");
        } else {
          companionBus.setActivity("remote", message.mode, message.subtitle);
        }
        if (
          message.mode === "speaking" &&
          companionBus.getLipSync().source !== "analyser"
        ) {
          companionBus.setLipSync({
            mouthOpen: message.mouthOpen,
            viseme: message.viseme,
            energy: message.energy,
            source: "remote",
          });
        }
      } finally {
        applyingRemote = false;
      }
      return;
    }

    if (message.type === "companion:lipsync") {
      if (companionBus.getLipSync().source === "analyser") return;
      applyingRemote = true;
      try {
        companionBus.setLipSync({
          mouthOpen: message.mouthOpen,
          viseme: message.viseme,
          energy: message.energy,
          source: "remote",
        });
      } finally {
        applyingRemote = false;
      }
    }
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelayMs = Math.min(reconnectDelayMs * 2, 15000);
      connect();
    }, reconnectDelayMs);
  };

  const connect = () => {
    if (closed) return;
    try {
      const socket = new WebSocket(wsUrl);
      ws = socket;

      socket.addEventListener("open", () => {
        reconnectDelayMs = 1500;
        sendPayload({
          type: "companion:hello",
          senderId,
          role,
        });
      });

      socket.addEventListener("message", (event) => {
        if (typeof event.data === "string") {
          handleIncoming(event.data);
        }
      });

      socket.addEventListener("close", () => {
        if (ws === socket) ws = null;
        scheduleReconnect();
      });

      socket.addEventListener("error", () => {
        // Close event handles reconnect cleanly
      });
    } catch {
      scheduleReconnect();
    }
  };

  const unsubState = companionBus.subscribeState((snapshot) => {
    if (applyingRemote) return;
    const msg: CompanionWireStateMessage = {
      type: "companion:state",
      senderId,
      mode: snapshot.mode,
      subtitle: snapshot.subtitle,
      mouthOpen: snapshot.lipSync.mouthOpen,
      viseme: snapshot.lipSync.viseme,
      energy: snapshot.lipSync.energy,
      updatedAt: snapshot.updatedAt,
    };
    sendPayload(msg);
  });

  const unsubLipSync = companionBus.subscribeLipSync((metrics) => {
    if (applyingRemote || metrics.source === "remote") return;
    const now = performance.now();
    const isClosing = metrics.mouthOpen === 0 && lastSentMouthOpen > 0;
    const delta = Math.abs(metrics.mouthOpen - lastSentMouthOpen);
    if (
      !isClosing &&
      now - lastLipSyncSentAt < COMPANION_LIPSYNC_MIN_INTERVAL_MS
    ) {
      return;
    }
    if (!isClosing && delta < 0.02 && metrics.viseme === lastSentViseme) {
      return;
    }
    lastLipSyncSentAt = now;
    lastSentMouthOpen = metrics.mouthOpen;
    lastSentViseme = metrics.viseme;

    const msg: CompanionWireLipSyncMessage = {
      type: "companion:lipsync",
      senderId,
      mouthOpen: metrics.mouthOpen,
      viseme: metrics.viseme,
      energy: metrics.energy,
      updatedAt: Date.now(),
    };
    sendPayload(msg);
  });

  connect();

  return () => {
    closed = true;
    unsubState();
    unsubLipSync();
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      try {
        ws.close();
      } catch {
        // Ignore close errors during teardown
      }
      ws = null;
    }
  };
}
