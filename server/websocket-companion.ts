/**
 * Shared Companion WebSocket Hub (/ws/companion) — Issue #253 Phase 2
 *
 * Fans out live CompanionStateSnapshot and throttled lip-sync frames across
 * all connected Meowstik surfaces (web app, /kiosk displays, Chrome Side Panel,
 * and future Wear OS / mobile clients) so low-power displays stay lip-synced
 * in real time without running local audio analysis.
 */

import { WebSocketServer, WebSocket } from "ws";
import type { Server, IncomingMessage } from "http";
import type { Duplex } from "stream";
import {
  COMPANION_WS_PATH,
  createIdleCompanionWireState,
  parseCompanionWireMessage,
  type CompanionMode,
  type CompanionWireMessage,
  type CompanionWireStateMessage,
} from "@shared/companion-protocol";

const clients = new Set<WebSocket>();
let latestState: CompanionWireStateMessage = createIdleCompanionWireState("server");

function sendJson(ws: WebSocket, payload: CompanionWireMessage): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch (err) {
    console.debug("[Companion WS] Failed to send frame:", err);
  }
}

function fanOut(payload: CompanionWireMessage, exclude?: WebSocket): void {
  const serialized = JSON.stringify(payload);
  clients.forEach((client) => {
    if (client === exclude || client.readyState !== WebSocket.OPEN) return;
    try {
      client.send(serialized);
    } catch (err) {
      console.debug("[Companion WS] Failed to broadcast frame:", err);
    }
  });
}

/**
 * Allows server-side triggers (tool loops, notifications, MCP events) to push
 * companion state directly to all connected displays.
 */
export function broadcastCompanionState(update: {
  mode: CompanionMode;
  subtitle?: string;
  senderId?: string;
}): void {
  latestState = {
    type: "companion:state",
    senderId: update.senderId ?? "server",
    mode: update.mode,
    subtitle: (update.subtitle ?? "").slice(0, 160),
    mouthOpen: 0,
    viseme: "closed",
    energy: 0,
    updatedAt: Date.now(),
  };
  fanOut(latestState);
}

export function getCompanionClientCount(): number {
  return clients.size;
}

export function setupCompanionWebSocket(httpServer: Server): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const pathname = request.url?.split("?", 1)[0];
      if (pathname === COMPANION_WS_PATH) {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
          handleConnection(ws);
        });
      }
    },
  );

  console.log(`[Companion WS] WebSocket hub initialized on ${COMPANION_WS_PATH}`);
}

function handleConnection(ws: WebSocket): void {
  clients.add(ws);
  // Immediately hydrate newly connected surfaces (e.g. /kiosk or Side Panel)
  sendJson(ws, latestState);

  ws.on("message", (data) => {
    const message = parseCompanionWireMessage(data.toString());
    if (!message) return;

    if (message.type === "companion:hello") {
      sendJson(ws, latestState);
      return;
    }

    if (message.type === "companion:state") {
      latestState = message;
      fanOut(message, ws);
      return;
    }

    if (message.type === "companion:lipsync") {
      latestState = {
        ...latestState,
        mouthOpen: message.mouthOpen,
        viseme: message.viseme,
        energy: message.energy,
        updatedAt: message.updatedAt,
      };
      fanOut(message, ws);
    }
  });

  ws.on("close", () => {
    clients.delete(ws);
  });

  ws.on("error", (error) => {
    console.debug("[Companion WS] Socket error:", error);
    clients.delete(ws);
  });
}
