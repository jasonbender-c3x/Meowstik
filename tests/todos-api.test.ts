import express from "express";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { mockedStorage } = vi.hoisted(() => ({
  mockedStorage: {
    getTodoItems: vi.fn(),
    getTodoStats: vi.fn(),
    createTodoItem: vi.fn(),
    getTodoItem: vi.fn(),
    updateTodoItem: vi.fn(),
    deleteTodoItem: vi.fn(),
    reorderTodoItems: vi.fn(),
    completeTodoItem: vi.fn(),
  },
}));

vi.mock("../server/storage", () => ({ storage: mockedStorage }));

import todoRouter from "../server/routes/todo";

describe("todo API", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as typeof req & { authStatus: { isAuthenticated: boolean; userId?: string } }).authStatus = {
        isAuthenticated: !!req.header("x-user-id"),
        userId: req.header("x-user-id"),
      };
      next();
    });
    app.use("/todos", todoRouter);

    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    baseUrl = `http://127.0.0.1:${address.port}/todos`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests before accessing todo data", async () => {
    const response = await fetch(baseUrl);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ success: false, error: "Not authenticated" });
    expect(mockedStorage.getTodoItems).not.toHaveBeenCalled();
  });

  it("lists tasks for the authenticated user and supports completed filtering", async () => {
    mockedStorage.getTodoItems.mockResolvedValue([]);

    const response = await fetch(`${baseUrl}?includeCompleted=true`, {
      headers: { "x-user-id": "user-123" },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: [], count: 0 });
    expect(mockedStorage.getTodoItems).toHaveBeenCalledWith("user-123", true);
  });

  it("does not allow task updates to change ownership", async () => {
    mockedStorage.updateTodoItem.mockResolvedValue({ id: "task-1", userId: "user-123" });

    const response = await fetch(`${baseUrl}/task-1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-user-id": "user-123" },
      body: JSON.stringify({ title: "Updated", userId: "other-user" }),
    });

    expect(response.status).toBe(200);
    expect(mockedStorage.updateTodoItem).toHaveBeenCalledWith("task-1", "user-123", { title: "Updated" });
  });

  it("returns not found when a task is outside the authenticated user's scope", async () => {
    mockedStorage.getTodoItem.mockResolvedValue(undefined);

    const response = await fetch(`${baseUrl}/task-1`, {
      headers: { "x-user-id": "other-user" },
    });

    expect(response.status).toBe(404);
    expect(mockedStorage.getTodoItem).toHaveBeenCalledWith("task-1", "other-user");
  });

  it("validates and applies explicit priorities when reordering tasks", async () => {
    const response = await fetch(`${baseUrl}/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "user-123" },
      body: JSON.stringify({ items: [{ id: "task-1", priority: 8 }] }),
    });

    expect(response.status).toBe(200);
    expect(mockedStorage.reorderTodoItems).toHaveBeenCalledWith("user-123", [{ id: "task-1", priority: 8 }]);
  });

  it("updates the priority of an existing task", async () => {
    mockedStorage.updateTodoItem.mockResolvedValue({ id: "task-1", priority: 8 });

    const response = await fetch(`${baseUrl}/task-1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-user-id": "user-123" },
      body: JSON.stringify({ priority: 8 }),
    });

    expect(response.status).toBe(200);
    expect(mockedStorage.updateTodoItem).toHaveBeenCalledWith("task-1", "user-123", { priority: 8 });
  });
});
