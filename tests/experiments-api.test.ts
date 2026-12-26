import express from "express";
import session from "express-session";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock("../server/storage", () => ({ storage: {} }));
vi.mock("../server/services/google-genai", () => ({
  createGoogleGenAI: () => ({ models: { generateContent } }),
}));

import experimentsRouter from "../server/routes/experiments";

describe("experiments API", () => {
  let server: Server;
  let baseUrl: string;
  let cookie: string;
  let csrfToken: string;
  const payload = {
    topic: "What should we do?",
    agent: { name: "First", systemPrompt: "Argue your case", temperature: 0.4 },
    transcript: [{ name: "Second", text: "My argument" }],
  };

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use(session({ secret: "test-session-secret", resave: false, saveUninitialized: false }));
    app.use((req, _res, next) => {
      (req as any).authStatus = { isAuthenticated: !!req.header("x-user-id"), userId: req.header("x-user-id") };
      next();
    });
    app.use("/experiments", experimentsRouter);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    baseUrl = `http://127.0.0.1:${address.port}/experiments`;
    const response = await fetch(`${baseUrl}/csrf-token`, { headers: { "x-user-id": "user-1" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    cookie = response.headers.get("set-cookie")!.split(";")[0];
    ({ csrfToken } = await response.json());
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  beforeEach(() => {
    generateContent.mockReset();
    generateContent.mockResolvedValue({ text: "A response" });
  });

  function post(body: unknown, headers: Record<string, string> = {}) {
    return fetch(`${baseUrl}/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "user-1", Cookie: cookie, "CSRF-Token": csrfToken, ...headers },
      body: JSON.stringify(body),
    });
  }

  it("requires authentication and a valid CSRF token", async () => {
    const unauthenticated = await post(payload, { "x-user-id": "" });
    const unprotected = await post(payload, { "CSRF-Token": "invalid" });
    expect(unauthenticated.status).toBe(401);
    expect(unprotected.status).toBe(403);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("validates prompt, temperature, and transcript bounds", async () => {
    for (const invalid of [
      { ...payload, topic: " " },
      { ...payload, agent: { ...payload.agent, systemPrompt: "x".repeat(4001) } },
      { ...payload, agent: { ...payload.agent, temperature: 3 } },
      { ...payload, transcript: Array(10).fill(payload.transcript[0]) },
    ]) {
      expect((await post(invalid)).status).toBe(400);
    }
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("sends the selected prompt, settings and transcript without tools", async () => {
    const response = await post(payload);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "A response" });
    expect(generateContent).toHaveBeenCalledOnce();
    const request = generateContent.mock.calls[0][0];
    expect(request.config).toEqual({ systemInstruction: "Argue your case", temperature: 0.4, maxOutputTokens: 1024 });
    expect(request.contents).toContain(JSON.stringify({ topic: payload.topic, transcript: payload.transcript }));
    expect(request.config.tools).toBeUndefined();
  });

  it("handles empty or failed model responses without exposing provider errors", async () => {
    generateContent.mockResolvedValueOnce({ text: "" }).mockRejectedValueOnce(new Error("provider details"));
    expect((await post(payload)).status).toBe(502);
    const response = await post(payload);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "Experiment generation failed" });
  });
});
