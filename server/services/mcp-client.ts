import { ChildProcess, spawn } from "child_process";
import * as fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_PATH = path.resolve(__dirname, "../../mcp/registry.json");

interface LocalMCPServerDefinition {
  description: string;
  package: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  enabled?: boolean;
}

interface RemoteMCPServerDefinition {
  description: string;
  transport: "streamable-http";
  url: string;
  enabled?: boolean;
  toolMappings?: Record<string, string>;
}

type MCPServerDefinition = LocalMCPServerDefinition | RemoteMCPServerDefinition;

interface MCPRegistry {
  version: number;
  servers: Record<string, MCPServerDefinition>;
}

export class MCPClient {
  private process: ChildProcess | null = null;
  private starting: Promise<void> | null = null;
  private requestId = 0;
  private pendingRequests = new Map<number, {
    resolve: (value: any) => void;
    reject: (error: any) => void;
  }>();
  private buffer = "";
  private initialized = false;

  constructor(private readonly serverId: string) {}

  private loadServerDefinition(): LocalMCPServerDefinition {
    if (!fs.existsSync(REGISTRY_PATH)) {
      throw new Error(`MCP registry not found at ${REGISTRY_PATH}`);
    }

    const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8")) as MCPRegistry;
    const definition = registry.servers[this.serverId];
    if (!definition) {
      throw new Error(`MCP server '${this.serverId}' is not registered`);
    }
    if (!("command" in definition) || !("args" in definition)) {
      throw new Error(`MCP server '${this.serverId}' is not a local stdio server`);
    }
    return definition;
  }

  private async startServer(): Promise<void> {
    const definition = this.loadServerDefinition();
    console.log(`Starting MCP server '${this.serverId}'`);

    const child = spawn(definition.command, definition.args, {
      stdio: ["pipe", "pipe", "inherit"],
      cwd: path.resolve(__dirname, "../.."),
      env: { ...process.env, ...definition.env },
    });
    this.process = child;
    child.stdout?.on("data", (data) => this.handleData(data));
    child.stdin?.on("error", () => { if (this.process === child) this.failPendingRequests(); });
    child.on("error", () => { if (this.process === child) this.failPendingRequests(); });
    child.on("exit", (code) => {
      console.log(`MCP server '${this.serverId}' exited with code ${code}`);
      if (this.process === child) {
        this.process = null;
        this.initialized = false;
        this.failPendingRequests();
      }
    });

    await this.sendRequest("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "meowstik", version: "1.0.0" },
    });
    this.sendNotification("notifications/initialized");
    this.initialized = true;
  }

  private failPendingRequests(): void {
    for (const pending of this.pendingRequests.values()) {
      pending.reject(new Error("MCP server process stopped"));
    }
    this.pendingRequests.clear();
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (!this.starting) {
      this.starting = this.startServer().catch((error) => {
        this.process?.kill();
        this.process = null;
        throw error;
      }).finally(() => { this.starting = null; });
    }
    await this.starting;
  }

  private handleData(chunk: Buffer): void {
    this.buffer += chunk.toString();

    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (!line.trim()) continue;

      try {
        const message = JSON.parse(line);
        if (message.id === undefined || !this.pendingRequests.has(message.id)) continue;

        const pending = this.pendingRequests.get(message.id)!;
        this.pendingRequests.delete(message.id);
        if (message.error) {
          pending.reject(new Error(message.error.message || "Unknown MCP error"));
        } else {
          pending.resolve(message.result);
        }
      } catch {
        // Ignore non-JSON diagnostic output from a server.
      }
    }
  }

  private sendNotification(method: string, params?: Record<string, unknown>): void {
    if (!this.process?.stdin) {
      throw new Error("MCP server process not running");
    }
    this.process.stdin.write(JSON.stringify({
      jsonrpc: "2.0",
      method,
      ...(params ? { params } : {}),
    }) + "\n");
  }

  private sendRequest(method: string, params: Record<string, unknown>): Promise<any> {
    const id = this.requestId++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error("MCP request timed out"));
      }, method === "tools/call" ? 960_000 : 60_000);
      this.pendingRequests.set(id, {
        resolve: (value) => { clearTimeout(timeout); resolve(value); },
        reject: (error) => { clearTimeout(timeout); reject(error); },
      });
      if (!this.process?.stdin) {
        clearTimeout(timeout);
        this.pendingRequests.delete(id);
        reject(new Error("MCP server process not running"));
        return;
      }

      this.process.stdin.write(JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params,
      }) + "\n");
    });
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<any> {
    await this.ensureInitialized();
    return this.sendRequest("tools/call", { name, arguments: args });
  }

  async listTools(cursor?: string): Promise<any> {
    await this.ensureInitialized();
    return this.sendRequest("tools/list", cursor ? { cursor } : {});
  }
}

export class RemoteMCPClient {
  private requestId = 0;
  private sessionId: string | null = null;
  private initialized = false;
  private initializing: Promise<void> | null = null;

  constructor(
    private readonly serverId: string,
    private readonly url: string,
    private readonly getAccessToken: () => Promise<string>,
  ) {}

  private async request(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const accessToken = await this.getAccessToken();
    const response = await fetch(this.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(method === "tools/call" ? 960_000 : 60_000),
      headers: {
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        ...(this.initialized ? { "MCP-Protocol-Version": "2025-03-26" } : {}),
        ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++this.requestId,
        method,
        params,
      }),
    });

    const returnedSessionId = response.headers.get("Mcp-Session-Id");
    if (returnedSessionId) this.sessionId = returnedSessionId;

    const body = await response.text();
    if (!response.ok) {
      throw new Error(`MCP server '${this.serverId}' returned ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/event-stream")) {
      const eventData = body
        .split("\n")
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).trim())
        .filter(Boolean)
        .pop();
      if (!eventData) throw new Error(`MCP server '${this.serverId}' returned an empty event stream`);
      const message = JSON.parse(eventData);
      if (message.error) throw new Error("MCP request failed");
      return message.result;
    }

    const message = JSON.parse(body);
    if (message.error) {
      throw new Error(`MCP server '${this.serverId}' request failed`);
    }
    return message.result;
  }

  private async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    const accessToken = await this.getAccessToken();
    const response = await fetch(this.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
      headers: {
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-03-26",
        ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method,
        params,
      }),
    });

    const returnedSessionId = response.headers.get("Mcp-Session-Id");
    if (returnedSessionId) this.sessionId = returnedSessionId;
    if (!response.ok && response.status !== 202) {
      throw new Error(`MCP server '${this.serverId}' notification failed with ${response.status}`);
    }
  }

  private async initialize(): Promise<void> {
    if (this.initialized) return;
    if (!this.initializing) {
      this.initializing = (async () => {
        await this.request("initialize", {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "meowstik", version: "1.0.0" },
        });
        await this.notify("notifications/initialized");
        this.initialized = true;
      })().finally(() => { this.initializing = null; });
    }
    await this.initializing;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<any> {
    await this.initialize();
    return this.request("tools/call", { name, arguments: args });
  }

  async listTools(cursor?: string): Promise<any> {
    await this.initialize();
    return this.request("tools/list", cursor ? { cursor } : {});
  }
}

export const mcpClient = new MCPClient("puppeteer");
export const notebookLmMcpClient = new MCPClient("notebooklm");
export const ionosMcpClient = new RemoteMCPClient(
  "ionos",
  "https://mcp.ionos.com/mcp",
  async () => {
    const token = process.env.IONOS_PAT?.trim();
    if (!token) {
      throw new Error("IONOS_PAT is not configured. Add an IONOS Personal Access Token in Meowstik Environment / Secrets.");
    }
    return token;
  },
);

const inspectorClients = new Map<string, MCPClient | RemoteMCPClient>([
  ["puppeteer", mcpClient],
  ["notebooklm", notebookLmMcpClient],
  ["ionos", ionosMcpClient],
]);

export function listMcpServers(): Array<{ id: string; description: string; supported: boolean }> {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8")) as MCPRegistry;
  return Object.entries(registry.servers).map(([id, definition]) => ({
    id,
    description: definition.description,
    supported: "command" in definition || id === "ionos",
  }));
}

export function getMcpInspectorClient(id: string): MCPClient | RemoteMCPClient | undefined {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8")) as MCPRegistry;
  if (!Object.hasOwn(registry.servers, id)) return undefined;
  const definition = registry.servers[id];
  if (definition.enabled === false) return undefined;
  const existing = inspectorClients.get(id);
  if (existing) return existing;
  if (!("command" in definition)) return undefined;
  const client = new MCPClient(id);
  inspectorClients.set(id, client);
  return client;
}

export function getGoogleWorkspaceMcpDefinition(): RemoteMCPServerDefinition | undefined {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8")) as MCPRegistry;
  const definition = registry.servers["google-workspace"];
  if (!definition || definition.enabled !== true) return undefined;
  if (!("url" in definition)) throw new Error("Invalid Google Workspace MCP configuration");
  return definition;
}
