import express from "express";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { searchDomainMock } = vi.hoisted(() => ({
  searchDomainMock: vi.fn(),
}));

vi.mock("../server/integrations/domain-search", () => ({
  searchDomain: searchDomainMock,
}));

vi.mock("../server/routes/middleware", () => ({
  asyncHandler: (handler: (req: unknown, res: unknown, next: (error?: unknown) => void) => unknown) =>
    (req: unknown, res: unknown, next: (error?: unknown) => void) =>
      Promise.resolve(handler(req, res, next)).catch(next),
}));

import domainsRouter from "../server/routes/domains";

describe("domain search API", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as typeof req & { authStatus: { userId?: string; isGuest: boolean } }).authStatus = {
        userId: req.header("x-user-id") || undefined,
        isGuest: !req.header("x-user-id"),
      };
      next();
    });
    app.use("/domains", domainsRouter);

    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    baseUrl = `http://127.0.0.1:${address.port}/domains/search`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated searches", async () => {
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "example.com" }),
    });

    expect(response.status).toBe(401);
    expect(searchDomainMock).not.toHaveBeenCalled();
  });

  it("validates input before performing a lookup", async () => {
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "user-123" },
      body: JSON.stringify({ domain: "x".repeat(254) }),
    });

    expect(response.status).toBe(400);
    expect(searchDomainMock).not.toHaveBeenCalled();
  });

  it("returns the combined search result to authenticated users", async () => {
    const searchResult = { domain: "example.com", suggestions: { items: [] } };
    searchDomainMock.mockResolvedValue(searchResult);

    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "user-123" },
      body: JSON.stringify({ domain: " Example.com " }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(searchResult);
    expect(searchDomainMock).toHaveBeenCalledWith("Example.com");
  });
});
