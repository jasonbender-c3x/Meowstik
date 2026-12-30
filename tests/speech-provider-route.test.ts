// @vitest-environment node
import express from "express";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../server/homeDevAuth", () => ({
  isHomeDevMode: () => false,
  createHomeDevSession: vi.fn(),
}));
vi.mock("../server/googleAuth", () => ({
  isAuthenticated: (req: express.Request, res: express.Response, next: express.NextFunction) =>
    req.headers["x-test-auth"] === "yes" ? next() : res.status(401).json({ message: "Unauthorized" }),
}));
vi.mock("../server/integrations/expressive-tts", () => ({
  generateSingleSpeakerAudio: vi.fn(),
}));
vi.mock("../server/integrations/voice-synthesis", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/integrations/voice-synthesis")>();
  return { ...actual, synthesizeSpeech: vi.fn().mockResolvedValue({ success: true, audioBase64: "audio" }) };
});

import speechRouter from "../server/routes/speech";
import { synthesizeSpeech } from "../server/integrations/voice-synthesis";

describe("speech provider route", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).authStatus = { isAuthenticated: req.headers["x-test-auth"] === "yes" };
      next();
    });
    app.use("/api/speech", speechRouter);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  it("blocks guest ElevenLabs requests and accepts authenticated styled requests", async () => {
    const send = (authenticated: boolean) => fetch(`${baseUrl}/api/speech/tts`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(authenticated ? { "x-test-auth": "yes" } : {}) },
      body: JSON.stringify({ text: "[style: professional] Review complete.", voice: "Charon", provider: "elevenlabs" }),
    });
    const guest = await send(false);
    expect(guest.status).toBe(401);
    expect(synthesizeSpeech).not.toHaveBeenCalled();
    const authenticated = await send(true);
    expect(authenticated.status).toBe(200);
    expect(await authenticated.json()).toMatchObject({ audioBase64: "audio" });
    expect(synthesizeSpeech).toHaveBeenCalledWith(
      { style: "professional", cleanText: "Review complete." }, "Charon", "elevenlabs",
    );
  });

  it("requires authentication and validates transcription request types", async () => {
    const url = `${baseUrl}/api/speech/transcribe`;
    const body = JSON.stringify({ audioBase64: 123, mimeType: "audio/webm" });
    const guest = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(guest.status).toBe(401);

    const authenticated = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-auth": "yes" },
      body,
    });
    expect(authenticated.status).toBe(400);
  });
});
