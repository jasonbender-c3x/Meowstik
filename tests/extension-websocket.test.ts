// @vitest-environment node
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import express from "express";
import { WebSocket } from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchToExtension,
  controlGemini,
  getConnectedExtensions,
  sendToExtension,
  setupExtensionWebSocket,
} from "../server/websocket-extension";

vi.mock("../server/services/computer-use", () => ({ computerUseService: {} }));
vi.mock("../server/storage", () => ({ storage: {} }));
vi.mock("@google/genai", () => ({ GoogleGenAI: class {} }));

import computerUseRouter from "../server/routes/computer-use";
import extensionRouter from "../server/routes/extension";

describe("extension WebSocket registry", () => {
  let server: Server;
  let baseUrl: string;
  let clients: WebSocket[];

  beforeEach(async () => {
    clients = [];
    const app = express();
    app.use(express.json());
    app.use("/api/extension", extensionRouter);
    app.use("/api/computer-use", computerUseRouter);
    server = createServer(app);
    setupExtensionWebSocket(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server address");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    for (const client of clients) client.terminate();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await vi.waitFor(() => expect(getConnectedExtensions()).toEqual([]));
  });

  async function connect(capabilities = ["scrape"]) {
    const client = new WebSocket(`${baseUrl.replace("http:", "ws:")}/api/extension/connect?test=1`);
    clients.push(client);
    await once(client, "open");
    client.send(JSON.stringify({ type: "extension_connected", capabilities, source: "background" }));
    await vi.waitFor(() => expect(getConnectedExtensions()[0]?.capabilities).toEqual(capabilities));
    return client;
  }

  it("reports the live connection and sends computer-use actions to the selected client", async () => {
    expect((await fetch(`${baseUrl}/api/computer-use/execute`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: { type: "click" } }),
    })).status).toBe(503);

    const client = await connect(["click", "screenshot"]);
    const [connection] = getConnectedExtensions();
    expect(connection.source).toBe("background");
    const status = await (await fetch(`${baseUrl}/api/extension/ws-status`)).json();
    expect(status.connected).toBe(1);
    expect(status.connections[0]).toMatchObject({ id: connection.id, capabilities: ["click", "screenshot"], source: "background" });

    const message = once(client, "message");
    const response = await fetch(`${baseUrl}/api/computer-use/execute`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ connectionId: connection.id, action: { type: "click", x: 10 } }),
    });
    expect(response.status).toBe(200);
    expect(JSON.parse((await message)[0].toString())).toEqual({
      type: "execute_command", command: "click", params: { type: "click", x: 10 },
    });
    expect(dispatchToExtension("unknown", { type: "screenshot" })).toBe(false);
    expect((await fetch(`${baseUrl}/api/computer-use/execute`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ connectionId: "unknown", action: { type: "click" } }),
    })).status).toBe(503);
  });

  it("correlates responses and rejects errors and disconnected requests", async () => {
    const client = await connect();
    const incoming = once(client, "message");
    const result = sendToExtension("capture_screenshot", { tabId: 7 });
    const request = JSON.parse((await incoming)[0].toString());
    expect(request).toMatchObject({ type: "capture_screenshot", tabId: 7 });
    client.send(JSON.stringify({ id: request.id, result: "image" }));
    await expect(result).resolves.toMatchObject({ result: "image" });

    const errorMessage = once(client, "message");
    const failed = sendToExtension("screenshot");
    const failedRequest = JSON.parse((await errorMessage)[0].toString());
    client.send(JSON.stringify({ id: failedRequest.id, error: "capture failed" }));
    await expect(failed).rejects.toThrow("capture failed");

    const pending = sendToExtension("page_content_request");
    const rejected = expect(pending).rejects.toThrow("Extension disconnected");
    client.close();
    await rejected;
  });

  it("sends one Gemini control request for one submit action", async () => {
    const client = await connect(["gemini_control"]);
    const incoming = once(client, "message");
    const result = controlGemini("submit", {
      text: "hello",
      injectDesktopCommander: true,
    }, 42);
    const request = JSON.parse((await incoming)[0].toString());

    expect(request).toMatchObject({
      type: "gemini_control",
      action: "submit",
      params: {
        text: "hello",
        injectDesktopCommander: true,
      },
      tabId: 42,
    });
    expect(request.action).toBe("submit");

    client.send(JSON.stringify({ id: request.id, result: { success: true, submitted: true } }));
    await expect(result).resolves.toMatchObject({ result: { submitted: true } });
  });

  it("keeps replacement requests alive when the previous socket closes", async () => {
    const first = await connect(["old"]);
    const oldId = getConnectedExtensions()[0].id;
    (first as any)._socket.pause();
    const oldRequest = sendToExtension("tab_control");
    const oldRejected = expect(oldRequest).rejects.toThrow("Extension disconnected");

    const second = await connect(["new"]);
    await oldRejected;
    expect(dispatchToExtension(oldId, { type: "screenshot" })).toBe(false);
    const incoming = once(second, "message");
    const request = sendToExtension("page_content_request");
    const sent = JSON.parse((await incoming)[0].toString());
    const firstClosed = once(first, "close");
    (first as any)._socket.resume();
    await firstClosed;
    second.send(JSON.stringify({ id: sent.id, content: "ok" }));
    await expect(request).resolves.toMatchObject({ content: "ok" });
    expect(getConnectedExtensions()[0].capabilities).toEqual(["new"]);
  });
});
