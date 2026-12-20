#!/usr/bin/env node

import os from "node:os";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { NotebookLM } from "../../../server/integrations/notebooklm/index.js";
import type { Source } from "../../../server/integrations/notebooklm/types.js";

const InitializeArgsSchema = z.object({}).default({});
const ManualLoginArgsSchema = z.object({
  timeoutMs: z.number().int().positive().max(900000).optional(),
}).default({});
const OpenNotebookArgsSchema = z.object({
  notebookId: z.string().min(1),
});
const AskArgsSchema = z.object({
  question: z.string().min(1),
});
const AddFileSourceArgsSchema = z.object({
  path: z.string().min(1),
  title: z.string().optional(),
});

const TOOLS: Tool[] = [
  {
    name: "notebooklm_initialize",
    description: "Initialize the persistent NotebookLM browser session without logging in.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "notebooklm_auth_status",
    description: "Check whether the current persistent NotebookLM session is authenticated.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "notebooklm_manual_login",
    description: "Open NotebookLM for user-assisted Google login. Requires NOTEBOOKLM_HEADLESS=false.",
    inputSchema: {
      type: "object",
      properties: {
        timeoutMs: {
          type: "number",
          description: "How long to wait for the user to finish login, in milliseconds.",
        },
      },
    },
  },
  {
    name: "notebooklm_open_notebook",
    description: "Open a NotebookLM notebook by ID.",
    inputSchema: {
      type: "object",
      properties: { notebookId: { type: "string" } },
      required: ["notebookId"],
    },
  },
  {
    name: "notebooklm_ask",
    description: "Ask a question in the currently open NotebookLM notebook.",
    inputSchema: {
      type: "object",
      properties: { question: { type: "string" } },
      required: ["question"],
    },
  },
  {
    name: "notebooklm_add_file_source",
    description: "Add a local file to the currently open NotebookLM notebook.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        title: { type: "string" },
      },
      required: ["path"],
    },
  },
  {
    name: "notebooklm_close",
    description: "Close the NotebookLM browser session.",
    inputSchema: { type: "object", properties: {} },
  },
];

function envBoolean(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (value === undefined) return fallback;
  return value === "1" || value === "true" || value === "yes";
}

function defaultPath(name: string, filename: string): string {
  return process.env[name] || path.join(os.homedir(), ".meowstik", filename);
}

function textResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

class NotebookLMServer {
  private readonly server: Server;
  private notebook: NotebookLM | null = null;
  private currentNotebookId: string | null = null;

  constructor() {
    this.server = new Server(
      { name: "notebooklm-mcp-server", version: "1.0.0" },
      { capabilities: { tools: {} } },
    );
    this.setupHandlers();
  }

  private setupHandlers(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: TOOLS,
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      switch (request.params.name) {
        case "notebooklm_initialize": {
          InitializeArgsSchema.parse(request.params.arguments);
          await this.ensureNotebook();
          return textResult({ initialized: true, headless: envBoolean("NOTEBOOKLM_HEADLESS", true) });
        }
        case "notebooklm_auth_status": {
          await this.ensureNotebook();
          return textResult({ authenticated: await this.notebook!.isAuthenticated() });
        }
        case "notebooklm_manual_login": {
          const args = ManualLoginArgsSchema.parse(request.params.arguments);
          await this.ensureNotebook();
          await this.notebook!.manualLogin(args.timeoutMs);
          return textResult({ authenticated: true });
        }
        case "notebooklm_open_notebook": {
          const args = OpenNotebookArgsSchema.parse(request.params.arguments);
          await this.ensureNotebook();
          await this.notebook!.openNotebook(args.notebookId);
          this.currentNotebookId = args.notebookId;
          return textResult({ opened: true, notebookId: args.notebookId });
        }
        case "notebooklm_ask": {
          const args = AskArgsSchema.parse(request.params.arguments);
          await this.ensureNotebook();
          const answer = await this.notebook!.ask(args.question);
          return textResult(answer);
        }
        case "notebooklm_add_file_source": {
          const args = AddFileSourceArgsSchema.parse(request.params.arguments);
          await this.ensureNotebook();
          const source: Source = { type: "file", path: args.path, title: args.title };
          return textResult(await this.notebook!.addSource(source));
        }
        case "notebooklm_close": {
          await this.close();
          return textResult({ closed: true });
        }
        default:
          throw new Error(`Unknown tool: ${request.params.name}`);
      }
    });
  }

  private async ensureNotebook(): Promise<void> {
    if (this.notebook) return;

    this.notebook = new NotebookLM({
      headless: envBoolean("NOTEBOOKLM_HEADLESS", true),
      userDataDir: defaultPath("NOTEBOOKLM_USER_DATA_DIR", "notebooklm-profile"),
      cookiePath: defaultPath("NOTEBOOKLM_COOKIE_PATH", "notebooklm-cookies.json"),
    });
    await this.notebook.initialize();
  }

  private async close(): Promise<void> {
    if (!this.notebook) return;
    await this.notebook.close();
    this.notebook = null;
    this.currentNotebookId = null;
  }

  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("NotebookLM MCP Server running on stdio");
  }
}

const server = new NotebookLMServer();
server.start().catch((error) => {
  console.error("Fatal error running NotebookLM MCP server:", error);
  process.exit(1);
});
