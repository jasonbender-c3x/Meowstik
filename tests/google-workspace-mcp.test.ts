import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { geminiFunctionDeclarations } from "../server/gemini-tools";

const mocks = vi.hoisted(() => ({ definition: vi.fn() }));
vi.mock("../server/services/mcp-client", () => ({
  getGoogleWorkspaceMcpDefinition: mocks.definition,
  RemoteMCPClient: class {},
}));
import { GoogleWorkspaceMcpAdapter } from "../server/services/google-workspace-mcp";

describe("owner-bound Google Workspace MCP adapter", () => {
  const caller = { userId: "workspace-owner", isAuthenticated: true, isGuest: false };
  const schema = geminiFunctionDeclarations.find(tool => tool.name === "gmail_read")!.parametersJsonSchema;
  let adapter: GoogleWorkspaceMcpAdapter;
  const listTools = vi.fn();
  const callTool = vi.fn();
  const createClient = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("GOOGLE_WORKSPACE_MCP_OWNER_ID", caller.userId);
    vi.stubEnv("GOOGLE_WORKSPACE_MCP_ACCESS_TOKEN", "test-only-mcp-token");
    vi.stubEnv("GOOGLE_WORKSPACE_MCP_LEGACY_FALLBACK", "true");
    mocks.definition.mockReturnValue({
      enabled: true, url: "https://workspace.example/mcp",
      toolMappings: { gmail_read: "approved_read" },
    });
    listTools.mockResolvedValue({ tools: [{ name: "approved_read", inputSchema: schema }] });
    callTool.mockResolvedValue({ content: [{ type: "text", text: "mail" }] });
    createClient.mockReturnValue({ listTools, callTool });
    adapter = new GoogleWorkspaceMcpAdapter(createClient);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("executes only the mapped compatible operation under the configured owner", async () => {
    expect(await adapter.execute("gmail_read", { messageId: "mail-id" }, caller)).toEqual({
      handled: true, result: { content: [{ type: "text", text: "mail" }] },
    });
    expect(callTool).toHaveBeenCalledWith("approved_read", { messageId: "mail-id" });
    expect(createClient).toHaveBeenCalledWith("https://workspace.example/mcp", "test-only-mcp-token");
  });

  it.each([
    undefined,
    { ...caller, userId: "other-user" },
    { ...caller, isAuthenticated: false },
    { ...caller, isGuest: true },
  ])("rejects unauthorized callers without discovery or native fallback: %j", async (context) => {
    await expect(adapter.execute("gmail_read", {}, context)).rejects.toThrow("configured authenticated owner");
    expect(createClient).not.toHaveBeenCalled();
    expect(callTool).not.toHaveBeenCalled();
  });

  it("keeps legacy behavior when disabled but fails closed on incomplete opt-in configuration", async () => {
    mocks.definition.mockReturnValueOnce(undefined);
    expect(await adapter.execute("gmail_read", {}, caller)).toEqual({ handled: false });
    vi.stubEnv("GOOGLE_WORKSPACE_MCP_ACCESS_TOKEN", "");
    await expect(adapter.execute("gmail_read", {}, caller)).rejects.toThrow("owner and credentials");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("does not use legacy credentials when registry configuration cannot be verified", async () => {
    mocks.definition.mockImplementation(() => { throw new Error("private diagnostic"); });
    await expect(adapter.execute("gmail_read", {}, caller)).rejects.toThrow("Could not verify");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("never forwards non-Google or unmapped tool names", async () => {
    for (const name of ["terminal", "arbitrary_remote_tool", "gmail_send"]) {
      expect(await adapter.execute(name, {}, caller)).toEqual({ handled: false });
    }
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each(["http://workspace.example/mcp", "https://workspace.example/mcp#fragment"])(
    "does not transmit credentials to unsafe endpoints: %s", async (url) => {
      mocks.definition.mockReturnValue({ url, toolMappings: { gmail_read: "approved_read" } });
      expect(await adapter.execute("gmail_read", {}, caller)).toEqual({ handled: false });
      expect(createClient).not.toHaveBeenCalled();
    },
  );

  it("uses paginated discovery without exposing other discovered tools", async () => {
    listTools.mockResolvedValueOnce({
      tools: [{ name: "admin_delete_everything", inputSchema: {} }], nextCursor: "second",
    });
    await adapter.execute("gmail_read", { messageId: "mail-id" }, caller);
    expect(listTools.mock.calls).toEqual([[undefined], ["second"]]);
    expect(callTool).toHaveBeenCalledTimes(1);
    expect(callTool.mock.calls[0][0]).toBe("approved_read");
  });

  it("preserves fallback on unavailable, absent or incompatible discovered capabilities", async () => {
    listTools.mockRejectedValueOnce(new Error("private diagnostic"));
    expect(await adapter.execute("gmail_read", {}, caller)).toEqual({ handled: false });
    listTools.mockResolvedValueOnce({ tools: [] });
    expect(await adapter.execute("gmail_read", {}, caller)).toEqual({ handled: false });
    listTools.mockResolvedValueOnce({ tools: [{ name: "approved_read", inputSchema: { type: "object" } }] });
    expect(await adapter.execute("gmail_read", {}, caller)).toEqual({ handled: false });
    expect(callTool).not.toHaveBeenCalled();
  });

  it("ignores documentation but does not ignore input properties named description", async () => {
    listTools.mockResolvedValueOnce({
      tools: [{ name: "approved_read", inputSchema: { ...(schema as object), description: "remote documentation" } }],
    });
    expect((await adapter.execute("gmail_read", {}, caller)).handled).toBe(true);
    listTools.mockResolvedValueOnce({
      tools: [{
        name: "approved_read",
        inputSchema: {
          ...(schema as object),
          properties: { ...(schema as { properties: object }).properties, description: { type: "string" } },
        },
      }],
    });
    expect(await adapter.execute("gmail_read", {}, caller)).toEqual({ handled: false });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("does not use the global legacy account unless the administrator explicitly authorizes fallback", async () => {
    vi.stubEnv("GOOGLE_WORKSPACE_MCP_LEGACY_FALLBACK", "");
    listTools.mockRejectedValueOnce(new Error("private diagnostic"));
    await expect(adapter.execute("gmail_read", {}, caller)).rejects.toThrow("legacy fallback is not authorized");
    expect(callTool).not.toHaveBeenCalled();
  });

  it.each(["throw", "isError", "malformed"])("does not replay started calls through fallback or leak diagnostics: %s", async (failure) => {
    if (failure === "throw") callTool.mockRejectedValueOnce(new Error("private-token-diagnostic"));
    else if (failure === "malformed") callTool.mockResolvedValueOnce(undefined);
    else callTool.mockResolvedValueOnce({ isError: true, content: [{ text: "private-token-diagnostic" }] });
    await expect(adapter.execute("gmail_read", {}, caller)).rejects.toThrow(
      "Google Workspace MCP operation failed; not retried through the legacy adapter",
    );
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("creates a new MCP session when credentials rotate", async () => {
    await adapter.execute("gmail_read", {}, caller);
    vi.stubEnv("GOOGLE_WORKSPACE_MCP_ACCESS_TOKEN", "rotated-test-token");
    await adapter.execute("gmail_read", {}, caller);
    expect(createClient).toHaveBeenCalledTimes(2);
  });
});
