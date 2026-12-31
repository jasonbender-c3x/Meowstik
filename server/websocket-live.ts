
/**
 * ╔═══════════════════════════════════════════════════════════════════════════╗
 * ║                     LIVE VOICE WEBSOCKET HANDLER                          ║
 * ║        Real-time Audio Streaming for Gemini Live API (Project Ghost)     ║
 * ╚═══════════════════════════════════════════════════════════════════════════╝
 * 
 * Enhanced with Computer Use function calling for hands-free desktop control
 */

import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { IncomingMessage } from "http";
import type { Duplex } from "stream";
import * as geminiLive from "./integrations/gemini-live";
import { getLiveSessionOwner, getLiveSessionBrowserSessionId } from "./integrations/gemini-live";
import { nativeBrowserSessionService } from "./services/native-browser-session";
import { ToolDispatcher } from "./services/tool-dispatcher";
import type { ToolCall } from "@shared/schema";

interface LiveWebSocketClient {
  ws: WebSocket;
  sessionId: string;
  isActive: boolean;
  browserSessionId?: string;
  lastTextTurn?: string;
  awaitingTextResponse: boolean;
  receivedTextResponseOutput: boolean;
  textRetryCount: number;
}

async function streamBrowserFrames(client: LiveWebSocketClient): Promise<void> {
  while (client.isActive && client.ws.readyState === WebSocket.OPEN) {
    if (client.browserSessionId) {
      const ownerId = getLiveSessionOwner(client.sessionId);
      if (ownerId) {
        const frame = await nativeBrowserSessionService.captureFrame(client.browserSessionId, ownerId).catch(() => undefined);
        if (frame) sendMessage(client.ws, { type: "browserFrame", data: frame });
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const activeClients = new Map<string, LiveWebSocketClient>();
const liveToolDispatcher = new ToolDispatcher();
const SERVER_TOOL_NAMES = new Set(["web_search", "get", "put", "append", "terminal"]);

export function setupLiveWebSocket(httpServer: Server): void {
  const wss = new WebSocketServer({ 
    noServer: true
  });

  httpServer.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = request.url;
    
    if (url?.startsWith("/api/live/stream/")) {
      const sessionId = url.split("/api/live/stream/")[1]?.split("?")[0];
      
      if (!sessionId) {
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
        handleConnection(ws, sessionId);
      });
    }
  });

  console.log("[Live WS] WebSocket server initialized");
}

async function handleConnection(ws: WebSocket, sessionId: string): Promise<void> {
  console.log(`[Live WS] Client connected: ${sessionId}`);

  const client: LiveWebSocketClient = {
    ws,
    sessionId,
    isActive: true,
    awaitingTextResponse: false,
    receivedTextResponseOutput: false,
    textRetryCount: 0,
  };
  client.browserSessionId = getLiveSessionBrowserSessionId(sessionId);

  activeClients.set(sessionId, client);

  startReceiving(client);
  streamBrowserFrames(client);

  ws.on("message", async (data) => {
    try {
      const message = JSON.parse(data.toString());

      if (message.type === "audio") {
        const result = await geminiLive.sendAudio(
          sessionId,
          message.data,
          message.mimeType || "audio/pcm"
        );

        if (!result.success) {
          sendError(ws, result.error || "Failed to send audio");
        }
      } else if (message.type === "text") {
        client.lastTextTurn = message.text;
        client.awaitingTextResponse = true;
        client.receivedTextResponseOutput = false;
        client.textRetryCount = 0;
        const result = await geminiLive.sendText(sessionId, message.text);

        if (!result.success) {
          sendError(ws, result.error || "Failed to send text");
        }
      } else if (message.type === "interrupt") {
        await geminiLive.interrupt(sessionId);
      } else if (message.type === "persona") {
        const result = await geminiLive.updateSystemInstruction(
          sessionId,
          message.systemInstruction
        );

        if (!result.success) {
          sendError(ws, result.error || "Failed to update persona");
        }
      } else if (message.type === "control") {
        if (!client.browserSessionId || !["user", "ai"].includes(message.mode)) {
          sendError(ws, "Native browser session is unavailable");
          return;
        }
        const ownerId = getLiveSessionOwner(sessionId);
        const changed = ownerId
          ? nativeBrowserSessionService.setControlMode(client.browserSessionId, ownerId, message.mode)
          : false;
        if (!changed) sendError(ws, "Native browser session not found");
        else sendMessage(ws, { type: "controlChanged", mode: message.mode });
      } else if (message.type === "functionResult") {
        // Send function execution result back to Gemini Live
        const result = await geminiLive.sendFunctionResult(
          sessionId,
          message.functionName,
          message.functionCallId,
          message.result
        );

        if (!result.success) {
          sendError(ws, result.error || "Failed to send function result");
        }
      }
    } catch (error) {
      console.error("[Live WS] Error processing message:", error);
      sendError(ws, "Invalid message format");
    }
  });

  ws.on("close", async () => {
    console.log(`[Live WS] Client disconnected: ${sessionId}`);
    client.isActive = false;
    activeClients.delete(sessionId);
    await geminiLive.closeLiveSession(sessionId);
  });

  ws.on("error", (error) => {
    console.error(`[Live WS] WebSocket error for ${sessionId}:`, error);
    client.isActive = false;
  });
}

async function startReceiving(client: LiveWebSocketClient): Promise<void> {
  try {
    while (client.isActive && client.ws.readyState === WebSocket.OPEN) {
      let restarted = false;

      for await (const response of geminiLive.receiveResponses(client.sessionId)) {
        if (!client.isActive || client.ws.readyState !== WebSocket.OPEN) {
          return;
        }

        if (response.type === "audio" && response.data) {
          client.receivedTextResponseOutput ||= client.awaitingTextResponse;
          sendMessage(client.ws, { type: "audio", data: response.data });
        } else if (response.type === "text" && response.text) {
          client.receivedTextResponseOutput ||= client.awaitingTextResponse;
          sendMessage(client.ws, { type: "text", text: response.text });
        } else if (response.type === "transcript" && response.text) {
          client.receivedTextResponseOutput ||= client.awaitingTextResponse;
          sendMessage(client.ws, { type: "transcript", text: response.text });
        } else if (response.type === "functionCall" && response.functionCall) {
          // Handle Computer Use function calls (Project Ghost)
          await handleFunctionCall(client, response.functionCall);
        } else if (response.type === "error") {
          if (await tryRecoverTextTurn(client, response.error, response.retryable)) {
            restarted = true;
            break;
          }

          resetPendingTextTurn(client);
          sendError(client.ws, response.error || "Connection to AI lost");
          client.ws.close();
          return;
        } else if (response.type === "end") {
          sendMessage(client.ws, { type: "end" });
        }
      }

      if (!restarted) {
        break;
      }
    }
  } catch (error) {
    console.error(`[Live WS] Error receiving responses for ${client.sessionId}:`, error);
    if (client.isActive && client.ws.readyState === WebSocket.OPEN) {
      resetPendingTextTurn(client);
      sendError(client.ws, "Connection to AI lost");
      client.ws.close();
    }
  }
}

function resetPendingTextTurn(client: LiveWebSocketClient): void {
  client.awaitingTextResponse = false;
  client.receivedTextResponseOutput = false;
  client.textRetryCount = 0;
}

async function tryRecoverTextTurn(
  client: LiveWebSocketClient,
  error: string | undefined,
  retryable: boolean | undefined,
): Promise<boolean> {
  if (
    !retryable ||
    !client.awaitingTextResponse ||
    client.receivedTextResponseOutput ||
    !client.lastTextTurn ||
    client.textRetryCount >= 1
  ) {
    return false;
  }

  client.textRetryCount += 1;
  console.warn(
    `[Live WS] Retrying live turn for ${client.sessionId} after upstream error: ${error || "unknown error"}`,
  );

  await new Promise((resolve) => setTimeout(resolve, 500));

  const recreated = await geminiLive.recreateLiveSession(client.sessionId);
  if (!recreated.success) {
    console.error(`[Live WS] Failed to recreate session ${client.sessionId}:`, recreated.error);
    return false;
  }

  const resent = await geminiLive.sendText(client.sessionId, client.lastTextTurn);
  if (!resent.success) {
    console.error(`[Live WS] Failed to resend text for ${client.sessionId}:`, resent.error);
    return false;
  }

  client.receivedTextResponseOutput = false;
  return true;
}

/**
 * Handle Computer Use function calls from Gemini Live (Project Ghost)
 */
async function handleFunctionCall(
  client: LiveWebSocketClient,
  functionCall: { id?: string; name: string; args: any }
): Promise<void> {
  console.log(`[Live WS] Function call: ${functionCall.name}`, functionCall.args);
  
  // Send function call to client for display
  sendMessage(client.ws, { 
    type: "functionCall", 
    functionCall 
  });

  if (functionCall.name.startsWith('computer_') && client.browserSessionId) {
    try {
      const ownerId = getLiveSessionOwner(client.sessionId);
      if (ownerId) {
        const delivery = await nativeBrowserSessionService.executeAction(
          client.browserSessionId,
          ownerId,
          { name: functionCall.name as any, args: functionCall.args || {} },
        );
        await geminiLive.sendFunctionResult(
          client.sessionId,
          functionCall.name,
          functionCall.id,
          delivery
        );

        sendMessage(client.ws, {
          type: "browserAction",
          functionCallId: functionCall.id,
          name: functionCall.name,
          status: delivery.success ? "executed" : "rejected",
          error: delivery.error,
        });
        if (delivery.screenshot) {
          sendMessage(client.ws, { type: "browserFrame", data: delivery.screenshot });
        }
      }
    } catch (error: any) {
      console.error(`[Live WS] Error executing function ${functionCall.name}:`, error);
      await geminiLive.sendFunctionResult(
        client.sessionId,
        functionCall.name,
        functionCall.id,
        { success: false, error: error.message }
      );
    }
  } else if (SERVER_TOOL_NAMES.has(functionCall.name)) {
    try {
      const toolCall: ToolCall = {
        id: functionCall.id || `live-${Date.now()}`,
        type: functionCall.name as ToolCall["type"],
        operation: functionCall.name,
        parameters: functionCall.args || {},
        priority: 0,
      };
      const result = await liveToolDispatcher.executeToolCall(toolCall);
      await geminiLive.sendFunctionResult(
        client.sessionId,
        functionCall.name,
        functionCall.id,
        result.success ? { success: true, result: result.result } : {
          success: false,
          error: result.error || "Live tool execution failed",
        }
      );
      console.log(`[Live WS] Executed ${functionCall.name}`);
    } catch (error: any) {
      console.error(`[Live WS] Error executing ${functionCall.name}:`, error);
      await geminiLive.sendFunctionResult(
        client.sessionId,
        functionCall.name,
        functionCall.id,
        { success: false, error: error.message || "Live tool execution failed" }
      );
    }
  } else if (!client.browserSessionId && functionCall.name.startsWith('computer_')) {
    sendMessage(client.ws, { 
      type: "error", 
      error: "No native browser session is available."
    });
    
    await geminiLive.sendFunctionResult(
      client.sessionId,
      functionCall.name,
      functionCall.id,
      { success: false, error: "No native browser session is available" }
    );
  }
}

function sendMessage(ws: WebSocket, message: object): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function sendError(ws: WebSocket, error: string): void {
  sendMessage(ws, { type: "error", error });
}


