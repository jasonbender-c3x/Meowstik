import { afterEach, describe, expect, it, vi } from "vitest";
import { RemoteMCPClient } from "../server/services/mcp-client";

describe("remote MCP transport", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("initializes, discovers and executes with server-only credentials and session headers", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: {} }), {
        headers: { "Mcp-Session-Id": "test-session" },
      }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: { tools: [] } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: { content: [] } })));
    vi.stubGlobal("fetch", fetchMock);
    const client = new RemoteMCPClient("test-workspace", "https://workspace.example/mcp", async () => "test-only-token");
    expect(await client.listTools("page")).toEqual({ tools: [] });
    expect(await client.callTool("approved_read", { messageId: "mail-id" })).toEqual({ content: [] });
    const requests = fetchMock.mock.calls.map(([_url, options]) => options);
    expect(requests.map(request => JSON.parse(request.body).method)).toEqual([
      "initialize", "notifications/initialized", "tools/list", "tools/call",
    ]);
    for (const request of requests) {
      expect(request.redirect).toBe("error");
      expect(request.headers.Authorization.split(" ")).toEqual(["Bearer", "test-only-token"]);
    }
    expect(requests[2].headers["Mcp-Session-Id"]).toBe("test-session");
    expect(requests[2].headers["MCP-Protocol-Version"]).toBe("2025-03-26");
    expect(JSON.parse(requests[3].body).params).toEqual({
      name: "approved_read", arguments: { messageId: "mail-id" },
    });
  });

  it("does not include upstream error bodies in diagnostics", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private-token-diagnostic", { status: 401 })));
    const client = new RemoteMCPClient("test-workspace", "https://workspace.example/mcp", async () => "test-only-token");
    await expect(client.listTools()).rejects.toThrow("returned 401");
    await expect(client.listTools()).rejects.not.toThrow("private-token-diagnostic");
  });
});
