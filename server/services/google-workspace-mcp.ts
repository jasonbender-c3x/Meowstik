import type { FunctionDeclaration } from "@google/genai";
import { geminiFunctionDeclarations } from "../gemini-tools";
import { getGoogleWorkspaceMcpDefinition, RemoteMCPClient } from "./mcp-client";

export interface GoogleWorkspaceCaller {
  userId?: string | null;
  isAuthenticated?: boolean;
  isGuest?: boolean;
}

interface DiscoveredTool {
  name: string;
  inputSchema: unknown;
}

interface WorkspaceClient {
  listTools(cursor?: string): Promise<{ tools: DiscoveredTool[]; nextCursor?: string }>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

const legacyDeclarations = new Map(
  geminiFunctionDeclarations
    .filter(declaration => /^(gmail|drive|calendar|docs|sheets|tasks|contacts)_/.test(declaration.name || ""))
    .map(declaration => [declaration.name!, declaration]),
);

function canonicalSchema(value: unknown): string {
  const schemaMaps = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
  const schemaChildren = new Set([
    "items", "prefixItems", "additionalItems", "additionalProperties", "unevaluatedItems",
    "unevaluatedProperties", "contains", "propertyNames", "not", "if", "then", "else",
    "allOf", "anyOf", "oneOf",
  ]);
  function normalize(item: unknown, schemaNode: boolean): unknown {
    if (Array.isArray(item)) return item.map(child => normalize(child, schemaNode));
    if (item === null || typeof item !== "object") return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .filter(([key]) => !schemaNode || !["description", "title", "$schema"].includes(key))
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => {
        if (schemaNode && schemaMaps.has(key) && child !== null && typeof child === "object" && !Array.isArray(child)) {
          return [key, Object.fromEntries(Object.entries(child)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([name, schema]) => [name, normalize(schema, true)]))];
        }
        return [key, normalize(child, schemaNode && schemaChildren.has(key))];
      }));
  }
  return JSON.stringify(normalize(value, true));
}

/**
 * Only an explicitly configured single owner may use this shared remote session.
 * Unavailable discovery permits fallback; a started call must never be replayed.
 */
export class GoogleWorkspaceMcpAdapter {
  private client?: WorkspaceClient;
  private configurationKey?: string;

  constructor(private readonly createClient = (
    url: string, token: string,
  ): WorkspaceClient => new RemoteMCPClient("google-workspace", url, async () => token)) {}

  async execute(
    name: string,
    args: Record<string, unknown>,
    caller?: GoogleWorkspaceCaller,
  ): Promise<{ handled: false } | { handled: true; result: unknown }> {
    const declaration = legacyDeclarations.get(name);
    if (!declaration) return { handled: false };

    let definition: ReturnType<typeof getGoogleWorkspaceMcpDefinition>;
    try {
      definition = getGoogleWorkspaceMcpDefinition();
    } catch {
      throw new Error("Could not verify Google Workspace MCP configuration");
    }
    if (!definition) return { handled: false };
    const owner = process.env.GOOGLE_WORKSPACE_MCP_OWNER_ID?.trim();
    const token = process.env.GOOGLE_WORKSPACE_MCP_ACCESS_TOKEN?.trim();
    if (!owner || !token) throw new Error("Google Workspace MCP owner and credentials must be configured");
    if (!caller?.isAuthenticated || caller.isGuest || !caller.userId || caller.userId !== owner) {
      throw new Error("Google Workspace MCP requires the configured authenticated owner");
    }
    const fallback = (): { handled: false } => {
      if (process.env.GOOGLE_WORKSPACE_MCP_LEGACY_FALLBACK !== "true") {
        throw new Error("Google Workspace MCP capability unavailable; legacy fallback is not authorized");
      }
      return { handled: false };
    };
    const remoteName = definition.toolMappings?.[name];
    if (!remoteName || !/^[A-Za-z0-9_.:-]{1,256}$/.test(remoteName)) return fallback();

    let url: URL;
    try {
      url = new URL(definition.url);
    } catch {
      return fallback();
    }
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return fallback();
    const key = JSON.stringify([url.href, token, owner]);
    if (key !== this.configurationKey) {
      this.client = this.createClient(url.href, token);
      this.configurationKey = key;
    }
    const client = this.client!;
    let tool: DiscoveredTool | undefined;
    try {
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < 20; page++) {
        const result = await client.listTools(cursor);
        if (!Array.isArray(result.tools)) return fallback();
        tool = result.tools.find(candidate => candidate.name === remoteName);
        if (tool) break;
        cursor = result.nextCursor;
        if (!cursor || seen.has(cursor)) return fallback();
        seen.add(cursor);
      }
      if (!tool || !this.matchesSchema(declaration, tool)) return fallback();
    } catch {
      return fallback();
    }
    try {
      const result = await client.callTool(remoteName, args);
      if (!result || typeof result !== "object" ||
          !Array.isArray((result as { content?: unknown }).content) ||
          (result as { isError?: boolean }).isError) {
        throw new Error("MCP operation failed");
      }
      return { handled: true, result };
    } catch {
      throw new Error("Google Workspace MCP operation failed; not retried through the legacy adapter");
    }
  }

  private matchesSchema(declaration: FunctionDeclaration, tool: DiscoveredTool): boolean {
    return canonicalSchema(declaration.parametersJsonSchema) === canonicalSchema(tool.inputSchema);
  }
}

export const googleWorkspaceMcpAdapter = new GoogleWorkspaceMcpAdapter();
