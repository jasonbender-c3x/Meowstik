import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import McpInspectorPage from "../client/src/pages/mcp-inspector";

describe("MCP inspector page", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/servers")) return { ok: true, json: async () => ({ servers: [{ id: "local", description: "Local server", supported: true }] }) };
      if (url.endsWith("/csrf-token")) return { ok: true, json: async () => ({ csrfToken: "test-csrf" }) };
      if (url.endsWith("/tools")) return { ok: true, json: async () => ({ result: { tools: [{ name: "query", description: "Query state", inputSchema: { type: "object" } }] } }) };
      return { ok: true, json: async () => ({ result: { content: [{ type: "text", text: "result text" }] } }) };
    }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  it("shows discovered tools and requires acknowledgement before executing", async () => {
    await act(async () => { root.render(<McpInspectorPage />); });
    const server = container.querySelector<HTMLSelectElement>("#mcp-server")!;
    await act(async () => { server.value = "local"; server.dispatchEvent(new Event("change", { bubbles: true })); });
    const load = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Load tools")!;
    await act(async () => { load.click(); });
    const tool = container.querySelector<HTMLSelectElement>("#mcp-tool")!;
    await act(async () => { tool.value = "query"; tool.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("Query state");
    expect(container.textContent).toContain('"type": "object"');
    const run = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Run tool")!;
    expect(run.disabled).toBe(true);
    await act(async () => { container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
    expect(run.disabled).toBe(false);
    await act(async () => { run.click(); });
    expect(container.textContent).toContain("result text");
    expect(run.disabled).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/mcp-inspector/servers/local/call", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ name: "query", arguments: {} }),
    }));
  });
});
