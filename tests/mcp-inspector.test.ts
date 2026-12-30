import express from "express";
import session from "express-session";
import csurf from "csurf";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listMcpServers: vi.fn(),
  getMcpInspectorClient: vi.fn(),
  listTools: vi.fn(),
  callTool: vi.fn(),
}));
vi.mock("../server/googleAuth", () => ({ getCsrfProtection: () => csurf() }));
vi.mock("../server/services/mcp-client", () => mocks);

import router from "../server/routes/mcp-inspector";

describe("MCP inspector API", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use(session({ secret: "test-session-secret", resave: false, saveUninitialized: false }));
    app.use((req, _res, next) => {
      const role = req.header("x-test-role");
      if (role) {
        req.user = { id: "test-user", role } as Express.User;
        req.authStatus = { isAuthenticated: true, userId: "test-user", isGuest: false };
      }
      next();
    });
    app.use("/inspector", router);
    app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(err.status || 500).json({ error: "Request rejected" });
    });
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Server did not start");
    base = `http://127.0.0.1:${address.port}/inspector`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getMcpInspectorClient.mockReturnValue({ listTools: mocks.listTools, callTool: mocks.callTool });
  });

  async function adminSession() {
    const response = await fetch(`${base}/csrf-token`, { headers: { "x-test-role": "admin" } });
    return { cookie: response.headers.get("set-cookie")!.split(";")[0], token: (await response.json()).csrfToken };
  }

  it("denies guests and non-admins before accessing the registry", async () => {
    expect((await fetch(`${base}/servers`)).status).toBe(401);
    expect((await fetch(`${base}/servers`, { headers: { "x-test-role": "user" } })).status).toBe(403);
    expect(mocks.listMcpServers).not.toHaveBeenCalled();
  });

  it("lists registry metadata without starting a server", async () => {
    mocks.listMcpServers.mockReturnValue([{ id: "local", description: "Local", supported: true }]);
    const response = await fetch(`${base}/servers`, { headers: { "x-test-role": "admin" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ servers: [{ id: "local", description: "Local", supported: true }] });
    expect(mocks.getMcpInspectorClient).not.toHaveBeenCalled();
  });

  it("requires CSRF protection for discovery and execution", async () => {
    const response = await fetch(`${base}/servers/local/tools`, {
      method: "POST", headers: { "x-test-role": "admin", "content-type": "application/json" }, body: "{}",
    });
    expect(response.status).toBe(403);
    expect(mocks.getMcpInspectorClient).not.toHaveBeenCalled();
  });

  it("forwards paginated discovery and explicit tool arguments", async () => {
    const { cookie, token } = await adminSession();
    const headers = { "x-test-role": "admin", "content-type": "application/json", cookie, "x-csrf-token": token };
    mocks.listTools.mockResolvedValue({ tools: [{ name: "query" }], nextCursor: "next" });
    const list = await fetch(`${base}/servers/local/tools`, { method: "POST", headers, body: JSON.stringify({ cursor: "page" }) });
    expect(await list.json()).toEqual({ result: { tools: [{ name: "query" }], nextCursor: "next" } });
    expect(mocks.listTools).toHaveBeenCalledWith("page");
    mocks.callTool.mockResolvedValue({ content: [{ type: "text", text: "done" }] });
    const call = await fetch(`${base}/servers/local/call`, {
      method: "POST", headers, body: JSON.stringify({ name: "query", arguments: { query: "hello" } }),
    });
    expect(await call.json()).toEqual({ result: { content: [{ type: "text", text: "done" }] } });
    expect(mocks.callTool).toHaveBeenCalledWith("query", { query: "hello" });
  });

  it("rejects malformed or unknown requests and hides upstream errors", async () => {
    const { cookie, token } = await adminSession();
    const headers = { "x-test-role": "admin", "content-type": "application/json", cookie, "x-csrf-token": token };
    const invalid = await fetch(`${base}/servers/local/call`, { method: "POST", headers, body: JSON.stringify({ name: "query", arguments: [] }) });
    expect(invalid.status).toBe(400);
    expect(mocks.getMcpInspectorClient).not.toHaveBeenCalled();
    mocks.getMcpInspectorClient.mockReturnValueOnce(undefined);
    expect((await fetch(`${base}/servers/unknown/tools`, { method: "POST", headers, body: "{}" })).status).toBe(404);
    mocks.listTools.mockRejectedValue(new Error("sensitive upstream detail"));
    const failed = await fetch(`${base}/servers/local/tools`, { method: "POST", headers, body: "{}" });
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toContain("sensitive upstream detail");
  });
});
