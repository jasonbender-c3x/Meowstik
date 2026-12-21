import express from "express";
import session from "express-session";
import csrf from "csurf";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const classify = vi.fn();
const sqlite = new Database(":memory:");
const db = drizzle(sqlite);
vi.mock("../server/db", () => ({ get db() { return db; } }));
vi.mock("../server/googleAuth", () => ({ getCsrfProtection: () => csrf() }));
vi.mock("../server/services/thought-classifier", () => ({ classifyThoughts: (...args: unknown[]) => classify(...args) }));

describe("thought buckets API", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    sqlite.exec(`
      CREATE TABLE thought_sources (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000));
      CREATE TABLE thought_items (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, source_id TEXT NOT NULL, bucket TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000));
    `);
    const app = express();
    app.set("trust proxy", 1);
    app.use(express.json());
    app.use(session({ secret: "test-session-secret", resave: false, saveUninitialized: false, cookie: { secure: true } }));
    app.use((req, _res, next) => {
      (req as any).authStatus = { isAuthenticated: !!req.header("x-user-id"), userId: req.header("x-user-id") };
      next();
    });
    const { default: router } = await import("../server/routes/thoughts");
    app.use("/thoughts", router);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Server did not start");
    base = `http://127.0.0.1:${address.port}/thoughts`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    sqlite.close();
  });

  beforeEach(() => {
    sqlite.exec("DELETE FROM thought_items; DELETE FROM thought_sources;");
    classify.mockReset();
  });

  async function token(user: string) {
    const response = await fetch(`${base}/csrf-token`, { headers: { "x-user-id": user, "x-forwarded-proto": "https" } });
    return { csrfToken: (await response.json()).csrfToken, cookie: response.headers.get("set-cookie")!.split(";")[0] };
  }

  it("requires authentication and CSRF protection", async () => {
    expect((await fetch(base)).status).toBe(401);
    const response = await fetch(base, {
      method: "POST",
      headers: { "x-user-id": "alice", "Content-Type": "application/json" },
      body: JSON.stringify({ content: "a thought" }),
    });
    expect(response.status).toBe(403);
    expect(classify).not.toHaveBeenCalled();
  });

  it("stores itemized thoughts with their exact source and isolates owners", async () => {
    classify.mockResolvedValue([{ content: "Make the UI clearer", bucket: "UI" }, { content: "Try a kiosk", bucket: "Kiosk" }]);
    const { csrfToken, cookie } = await token("alice");
    const wall = "  Make the UI clearer.\nTry a kiosk.  ";
    const response = await fetch(base, {
      method: "POST",
      headers: { "x-user-id": "alice", "Content-Type": "application/json", "X-CSRF-Token": csrfToken, cookie },
      body: JSON.stringify({ content: wall }),
    });
    expect(response.status).toBe(201);
    const own = await (await fetch(base, { headers: { "x-user-id": "alice" } })).json();
    expect(own.items).toHaveLength(2);
    expect(own.items.map((item: any) => item.bucket)).toEqual(expect.arrayContaining(["UI", "Kiosk"]));
    expect(own.items.every((item: any) => item.sourceContent === wall && item.sourceId === own.items[0].sourceId)).toBe(true);
    const other = await (await fetch(base, { headers: { "x-user-id": "bob" } })).json();
    expect(other.items).toEqual([]);
  });

  it("retains no partial source on classifier failure and validates input", async () => {
    const { csrfToken, cookie } = await token("alice");
    const headers = { "x-user-id": "alice", "Content-Type": "application/json", "X-CSRF-Token": csrfToken, cookie };
    expect((await fetch(base, { method: "POST", headers, body: JSON.stringify({ content: "   " }) })).status).toBe(400);
    classify.mockRejectedValue(new Error("failure"));
    expect((await fetch(base, { method: "POST", headers, body: JSON.stringify({ content: "a thought" }) })).status).toBe(503);
    expect(sqlite.prepare("SELECT count(*) AS count FROM thought_sources").get()).toEqual({ count: 0 });
  });

  it("rolls back the source if saving the classified items fails", async () => {
    const { csrfToken, cookie } = await token("alice");
    classify.mockResolvedValue([{ content: null, bucket: "UI" }]);
    const response = await fetch(base, {
      method: "POST",
      headers: { "x-user-id": "alice", "Content-Type": "application/json", "X-CSRF-Token": csrfToken, cookie },
      body: JSON.stringify({ content: "a thought" }),
    });
    expect(response.status).toBe(503);
    expect(sqlite.prepare("SELECT count(*) AS count FROM thought_sources").get()).toEqual({ count: 0 });
  });
});
