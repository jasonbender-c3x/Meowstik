
/**
 * JIT (Just-In-Time) Tool Protocol v2
 * 
 * Compressed manifest with schema definition + full tool list.
 * No per-tool examples needed - single generic schema covers all.
 */

import { type FunctionDeclaration, type GoogleGenAI } from "@google/genai";
import { createGoogleGenAI, isVertexAIConfigured } from "./google-genai";

// Tool categories for classification
export type ToolCategory = 
  | "email"
  | "calendar"
  | "drive"
  | "docs"
  | "sheets"
  | "tasks"
  | "github"
  | "search"
  | "file"
  | "desktop"
  | "voice"
  | "browser"
  | "codebase"
  | "contacts"
  | "queue"
  | "notebooklm"
  | "domains"
  | "database"
  | "todo"
  | "sms"
  | "general";

// Tool prediction result
export interface ToolPrediction {
  categories: ToolCategory[];
  confidence: number;
  reasoning: string;
}

// Compressed tool definition (name + params only)
interface ToolDef {
  name: string;
  params: string;
  category: ToolCategory;
}

// ============================================================================
// COMPLETE TOOL MANIFEST
// ============================================================================

const ALL_TOOLS: ToolDef[] = [
  // === GENERAL (1) ===
  { name: "debug_echo", params: "message:string", category: "general" },
  
  // === FILE (5) - Paths support prefixes: server: (default), client:, editor: ===
  { name: "file_get", params: "path:string (prefix: server:, client:, editor:)", category: "file" },
  { name: "file_put", params: "path:string (prefix: server:, client:, editor:), content:string", category: "file" },
  { name: "file_ingest", params: "path:string", category: "file" },
  { name: "terminal_execute", params: "command:string (prefix: server:, client:), timeout?:number", category: "file" },
  { name: "editor_load", params: "path:string", category: "file" },

  // === DESKTOP / COMPUTER USE (7) ===
  { name: "computer_screenshot", params: "fullScreen?:boolean", category: "desktop" },
  { name: "computer_click", params: "x:number, y:number, button?:left|right|middle", category: "desktop" },
  { name: "computer_type", params: "text:string", category: "desktop" },
  { name: "computer_key", params: "key:string, modifiers?:array", category: "desktop" },
  { name: "computer_scroll", params: "direction:up|down|left|right, amount?:number", category: "desktop" },
  { name: "computer_move", params: "x:number, y:number", category: "desktop" },
  { name: "computer_wait", params: "delay:number", category: "desktop" },
  
  // === EMAIL (4) ===
  { name: "gmail_list", params: "maxResults?:number", category: "email" },
  { name: "gmail_read", params: "messageId:string", category: "email" },
  { name: "gmail_send", params: "to:string, subject:string, body:string, cc?, bcc?", category: "email" },
  { name: "gmail_search", params: "query:string, maxResults?:number", category: "email" },
  
  // === SMS / TWILIO (4) ===
  { name: "sms_send", params: "to:string (E.164 phone), body:string (1-1600 chars)", category: "sms" },
  { name: "sms_list", params: "limit?:number", category: "sms" },
  { name: "call_make", params: "to:string (E.164 phone), message?:string (TTS), twimlUrl?:string", category: "sms" },
  { name: "call_list", params: "limit?:number", category: "sms" },
  
  // === CALENDAR (5) ===
  { name: "calendar_list", params: "(none)", category: "calendar" },
  { name: "calendar_events", params: "calendarId?, timeMin?, timeMax?, maxResults?", category: "calendar" },
  { name: "calendar_create", params: "summary:string, start:string, end:string, description?, location?", category: "calendar" },
  { name: "calendar_update", params: "eventId:string, summary?, start?, end?, description?", category: "calendar" },
  { name: "calendar_delete", params: "eventId:string", category: "calendar" },
  
  // === DRIVE (6) ===
  { name: "drive_list", params: "folderId?, maxResults?", category: "drive" },
  { name: "drive_read", params: "fileId:string", category: "drive" },
  { name: "drive_search", params: "query:string, maxResults?", category: "drive" },
  { name: "drive_create", params: "name:string, content:string, mimeType?, folderId?", category: "drive" },
  { name: "drive_update", params: "fileId:string, content:string", category: "drive" },
  { name: "drive_delete", params: "fileId:string", category: "drive" },
  
  // === DOCS (4) ===
  { name: "docs_read", params: "documentId:string", category: "docs" },
  { name: "docs_create", params: "title:string, content?:string", category: "docs" },
  { name: "docs_append", params: "documentId:string, content:string", category: "docs" },
  { name: "docs_replace", params: "documentId:string, find:string, replace:string", category: "docs" },
  
  // === SHEETS (5) ===
  { name: "sheets_read", params: "spreadsheetId:string, range:string", category: "sheets" },
  { name: "sheets_create", params: "title:string", category: "sheets" },
  { name: "sheets_write", params: "spreadsheetId:string, range:string, values:array", category: "sheets" },
  { name: "sheets_append", params: "spreadsheetId:string, range:string, values:array", category: "sheets" },
  { name: "sheets_clear", params: "spreadsheetId:string, range:string", category: "sheets" },
  
  // === TASKS (6) ===
  { name: "tasks_list", params: "(none)", category: "tasks" },
  { name: "tasks_get", params: "taskListId:string", category: "tasks" },
  { name: "tasks_create", params: "title:string, notes?, due?, taskListId?", category: "tasks" },
  { name: "tasks_update", params: "taskId:string, title?, notes?, due?", category: "tasks" },
  { name: "tasks_delete", params: "taskId:string", category: "tasks" },
  { name: "tasks_complete", params: "taskId:string", category: "tasks" },
  
  // === GITHUB (15) ===
  { name: "github_repos", params: "username?, org?, type?", category: "github" },
  { name: "github_repo_get", params: "owner:string, repo:string", category: "github" },
  { name: "github_repo_search", params: "query:string, maxResults?", category: "github" },
  { name: "github_contents", params: "owner:string, repo:string, path:string", category: "github" },
  { name: "github_file_read", params: "owner:string, repo:string, path:string, ref?", category: "github" },
  { name: "github_code_search", params: "query:string, owner?, repo?", category: "github" },
  { name: "github_issues", params: "owner:string, repo:string, state?, labels?", category: "github" },
  { name: "github_issue_get", params: "owner:string, repo:string, issueNumber:number", category: "github" },
  { name: "github_issue_create", params: "owner:string, repo:string, title:string, body?", category: "github" },
  { name: "github_issue_update", params: "owner:string, repo:string, issueNumber:number, title?, body?, state?", category: "github" },
  { name: "github_issue_comment", params: "owner:string, repo:string, issueNumber:number, body:string", category: "github" },
  { name: "github_pulls", params: "owner:string, repo:string, state?", category: "github" },
  { name: "github_pull_get", params: "owner:string, repo:string, pullNumber:number", category: "github" },
  { name: "github_commits", params: "owner:string, repo:string, sha?, path?", category: "github" },
  { name: "github_user", params: "username?", category: "github" },
  
  // === SEARCH (12) ===
  { name: "search", params: "query:string, scope?", category: "search" },
  { name: "web_search", params: "query:string, maxTokens?, searchRecency?, domains?", category: "search" },
  { name: "google_search", params: "query:string, maxResults?", category: "search" },
  { name: "domain_search", params: "domain:string", category: "domains" },
  
  // === HTTP CLIENT (3) ===
  { name: "http_get", params: "url:string, headers?:object, params?:object, timeout?:number", category: "search" },
  { name: "http_post", params: "url:string, headers?:object, body:string|object, timeout?:number", category: "search" },
  { name: "http_put", params: "url:string, headers?:object, body:string|object, timeout?:number", category: "search" },
  
  // === BROWSER (7) ===
  // Removed browserbase tools
  { name: "puppeteer_navigate", params: "url:string", category: "browser" },
  { name: "puppeteer_click", params: "selector:string", category: "browser" },
  { name: "puppeteer_type", params: "selector:string, text:string", category: "browser" },
  { name: "puppeteer_screenshot", params: "path:string", category: "browser" },
  { name: "puppeteer_evaluate", params: "script:string", category: "browser" },
  { name: "puppeteer_content", params: "(none)", category: "browser" },
  
  // === CONTACTS (6) ===
  { name: "contacts_list", params: "maxResults?:number", category: "contacts" },
  { name: "contacts_search", params: "query:string", category: "contacts" },
  { name: "contacts_get", params: "resourceName:string", category: "contacts" },
  { name: "contacts_create", params: "givenName:string, familyName?, email?, phone?", category: "contacts" },
  { name: "contacts_update", params: "resourceName:string, givenName?, familyName?, email?, phone?", category: "contacts" },
  { name: "contacts_delete", params: "resourceName:string", category: "contacts" },
  
  // === QUEUE (4) ===
  { name: "queue_create", params: "name:string, description?", category: "queue" },
  { name: "queue_batch", params: "queueId:string, tasks:array", category: "queue" },
  { name: "queue_list", params: "status?", category: "queue" },
  { name: "queue_start", params: "queueId:string", category: "queue" },
];

// ============================================================================
// SCHEMA DEFINITION (single generic example)
// ============================================================================

const TOOL_SCHEMA = `## Tool Call Schema

All tools use this JSON structure:
\`\`\`json
{
  "type": "<tool_name>",
  "id": "<unique_id>",
  "parameters": { <tool_params> }
}
\`\`\`

## Path Prefix Routing (file_get, file_put, terminal_execute)
- \`server:path\` or just \`path\` → Server filesystem (Replit workspace, default)
- \`client:/path\` → Client-side workspace when an active client integration is connected
- \`editor:filename\` → Monaco editor canvas (for live editing)

## Native Browser Computer Use
- \`computer_screenshot\` → capture the current frame from the active native Live browser
- \`computer_click\`, \`computer_type\`, \`computer_key\`, \`computer_scroll\`, \`computer_move\` → control the native Live browser after AI handoff
- \`computer_wait\` → pause before the next browser action

Examples:
- \`{"type": "file_get", "id": "f1", "parameters": {"path": "package.json"}}\` → reads from server
- \`{"type": "file_get", "id": "f2", "parameters": {"path": "client:/home/user/file.txt"}}\` → reads from user's computer
- \`{"type": "file_put", "id": "f3", "parameters": {"path": "editor:app.tsx", "content": "..."}}\` → saves to editor
- \`{"type": "terminal_execute", "id": "t1", "parameters": {"command": "client:ls -la"}}\` → runs on user's computer

Example (general):
\`\`\`json
{"type": "gmail_send", "id": "e1", "parameters": {"to": "user@example.com", "subject": "Hello", "body": "Message"}}
\`\`\``;

// ============================================================================
// COMPRESSED MANIFEST BUILDER
// ============================================================================

function buildCompressedManifest(categories?: ToolCategory[]): string {
  let manifest = TOOL_SCHEMA + "\n\n## Available Tools\n\n";
  
  // Group tools by category
  const byCategory = new Map<ToolCategory, ToolDef[]>();
  
  for (const tool of ALL_TOOLS) {
    // If categories specified, filter to only those
    if (categories && categories.length > 0 && !categories.includes(tool.category) && tool.category !== "general") {
      continue;
    }
    
    if (!byCategory.has(tool.category)) {
      byCategory.set(tool.category, []);
    }
    byCategory.get(tool.category)!.push(tool);
  }
  
  // Build table per category
  for (const [category, tools] of Array.from(byCategory.entries())) {
    manifest += `### ${category.toUpperCase()}\n`;
    manifest += "| Tool | Parameters |\n";
    manifest += "|------|------------|\n";
    for (const tool of tools) {
      manifest += `| ${tool.name} | ${tool.params} |\n`;
    }
    manifest += "\n";
  }
  
  return manifest;
}

// Category keywords for prediction
const CATEGORY_KEYWORDS: Record<ToolCategory, string[]> = {
  email: ["email", "mail", "inbox", "send", "message", "unread", "gmail", "reply", "forward"],
  calendar: ["calendar", "event", "meeting", "schedule", "appointment", "remind", "when", "today", "tomorrow", "week"],
  drive: ["drive", "file", "folder", "document", "upload", "download", "share", "storage", "google drive"],
  docs: ["doc", "document", "google doc", "write", "draft", "text"],
  sheets: ["sheet", "spreadsheet", "excel", "data", "table", "cell", "row", "column"],
  tasks: ["task", "todo", "to-do", "checklist", "reminder", "done", "complete"],
  github: ["github", "repo", "repository", "code", "commit", "pull request", "pr", "issue", "branch"],
  search: ["search", "find", "look up", "google", "web", "internet", "research", "exa"],
  file: ["file", "read", "write", "edit", "editor", "code", "save", "open", "terminal", "command", "shell", "run"],
  desktop: ["desktop", "screen", "screenshot", "click", "type", "keyboard", "mouse", "scroll", "computer use"],
  voice: [], // Removed - no longer used
  sms: ["sms", "text", "message", "phone", "call", "twilio"],
  browser: ["browser", "webpage", "website", "url", "screenshot", "navigate", "scrape"],
  codebase: ["codebase", "analyze", "project", "structure", "glossary"],
  contacts: ["contact", "person", "phone", "address", "people"],
  queue: ["queue", "batch", "parallel", "tasks"],
  notebooklm: ["notebooklm", "notebook", "source", "notebook question"],
  domains: ["domain", "domains", "whois", "rdap", "domain search", "domain name", "domain availability", "aftermarket"],
  database: ["database", "sql", "sqlite", "table", "query the db"],
  todo: ["todo", "to-do", "to do", "task list", "checklist"],
  general: [],
};

const ALWAYS_AVAILABLE_TOOLS = new Set([
  "terminal",
  "get",
  "put",
  "append",
  "say",
  "web_search",
]);

const TOOL_CATEGORY_BY_NAME: Record<string, ToolCategory> = {
  gmail_list: "email",
  gmail_read: "email",
  gmail_search: "email",
  gmail_send: "email",
  calendar_list: "calendar",
  calendar_events: "calendar",
  calendar_create: "calendar",
  calendar_update: "calendar",
  calendar_delete: "calendar",
  drive_list: "drive",
  drive_read: "drive",
  drive_search: "drive",
  drive_create: "drive",
  drive_update: "drive",
  drive_delete: "drive",
  docs_read: "docs",
  docs_create: "docs",
  docs_append: "docs",
  docs_replace: "docs",
  sheets_read: "sheets",
  sheets_write: "sheets",
  sheets_append: "sheets",
  sheets_create: "sheets",
  sheets_clear: "sheets",
  tasks_list: "tasks",
  tasks_get: "tasks",
  tasks_create: "tasks",
  tasks_update: "tasks",
  tasks_complete: "tasks",
  tasks_delete: "tasks",
  contacts_list: "contacts",
  contacts_search: "contacts",
  contacts_create: "contacts",
  contacts_update: "contacts",
  contacts_get: "contacts",
  contacts_delete: "contacts",
  notebooklm_initialize: "notebooklm",
  notebooklm_auth_status: "notebooklm",
  notebooklm_manual_login: "notebooklm",
  notebooklm_open_notebook: "notebooklm",
  notebooklm_ask: "notebooklm",
  notebooklm_add_file_source: "notebooklm",
  notebooklm_close: "notebooklm",
  domain_search: "domains",
  db_tables: "database",
  db_query: "database",
  db_insert: "database",
  db_delete: "database",
  todo_list: "todo",
  todo_add: "todo",
  todo_update: "todo",
  todo_complete: "todo",
  todo_remove: "todo",
  puppeteer_navigate: "browser",
  puppeteer_click: "browser",
  puppeteer_type: "browser",
  puppeteer_screenshot: "browser",
  puppeteer_evaluate: "browser",
  puppeteer_content: "browser",
  http_get: "search",
  http_post: "search",
  http_put: "search",
  http_patch: "search",
  http_delete: "search",
  sms_send: "sms",
  sms_list: "sms",
  call_make: "sms",
  call_list: "sms",
  computer_click: "desktop",
  computer_type: "desktop",
  computer_key: "desktop",
  computer_scroll: "desktop",
  computer_move: "desktop",
  computer_screenshot: "desktop",
  computer_wait: "desktop",
  camera: "desktop",
  cast: "desktop",
};

// ============================================================================
// JIT TOOL PROTOCOL CLASS
// ============================================================================

class JITToolProtocol {
  private ai: GoogleGenAI | null = null;
  
  constructor() {
    if (isVertexAIConfigured()) {
      this.ai = createGoogleGenAI();
    }
  }

  /**
   * Fast prediction of which tool categories are needed based on user query
   */
  async predictTools(userQuery: string): Promise<ToolPrediction> {
    // First, try keyword-based fast prediction
    const keywordCategories = this.keywordBasedPrediction(userQuery);
    
    // If we have high-confidence keyword matches, use those
    if (keywordCategories.length > 0) {
      return {
        categories: keywordCategories,
        confidence: 0.8,
        reasoning: `Keyword match: ${keywordCategories.join(", ")}`,
      };
    }

    // Otherwise, use LLM for more nuanced prediction
    if (this.ai) {
      try {
        const prediction = await this.llmBasedPrediction(userQuery);
        return prediction;
      } catch (err) {
        console.error("[JIT] LLM prediction failed:", err);
      }
    }

    // Fallback to general tools only
    return {
      categories: ["general"],
      confidence: 0.5,
      reasoning: "Fallback to general",
    };
  }

  /**
   * Fast keyword-based prediction (no API call)
   */
  private keywordBasedPrediction(query: string): ToolCategory[] {
    const lowerQuery = query.toLowerCase();
    const matchedCategories: ToolCategory[] = [];

    for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
      for (const keyword of keywords) {
        if (lowerQuery.includes(keyword)) {
          matchedCategories.push(category as ToolCategory);
          break;
        }
      }
    }

    return matchedCategories;
  }

  /**
   * LLM-based prediction for complex queries
   */
  private async llmBasedPrediction(query: string): Promise<ToolPrediction> {
    if (!this.ai) {
      return { categories: ["general"], confidence: 0.5, reasoning: "No API key" };
    }

    const categoryList = Object.keys(CATEGORY_KEYWORDS).join(", ");
    
    const prompt = `Predict tool categories for: "${query}"
Categories: ${categoryList}
JSON only: {"categories": ["cat1"], "confidence": 0.9, "reasoning": "brief"}`;

    const response = await this.ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: 0.1, maxOutputTokens: 100 },
    });

    try {
      const text = response.text?.replace(/```json\n?|\n?```/g, "").trim() || "";
      const parsed = JSON.parse(text);
      return {
        categories: parsed.categories || ["general"],
        confidence: parsed.confidence || 0.7,
        reasoning: parsed.reasoning || "LLM prediction",
      };
    } catch {
      return { categories: ["general"], confidence: 0.5, reasoning: "Parse error" };
    }
  }

  /**
   * Build context-optimized tool manifest based on predictions
   */
  buildToolContext(prediction: ToolPrediction): string {
    // If general only, return full manifest
    if (prediction.categories.length === 0 || 
        (prediction.categories.length === 1 && prediction.categories[0] === "general")) {
      return buildCompressedManifest();
    }
    
    // Otherwise return filtered manifest
    return buildCompressedManifest(prediction.categories);
  }

  /**
   * Get the full tool context for a user message
   */
  async getOptimizedToolContext(userQuery: string): Promise<{
    context: string;
    prediction: ToolPrediction;
  }> {
    const prediction = await this.predictTools(userQuery);
    const context = this.buildToolContext(prediction);
    
    return { context, prediction };
  }

  /**
   * Get full compressed manifest (all tools)
   */
  getFullManifest(): string {
    return buildCompressedManifest();
  }

  /**
   * Get all tool definitions
   */
  getAllTools(): ToolDef[] {
    return [...ALL_TOOLS];
  }

  /**
   * Get tools by category
   */
  getToolsByCategory(category: ToolCategory): ToolDef[] {
    return ALL_TOOLS.filter(t => t.category === category);
  }

  /**
   * Select native Gemini declarations for one request.
   *
   * This is the production JIT path: it filters the declarations that are
   * actually sent to Gemini instead of returning a text-only manifest.
   */
  async selectToolDeclarations(
    userQuery: string,
    declarations: FunctionDeclaration[],
  ): Promise<{ declarations: FunctionDeclaration[]; prediction: ToolPrediction }> {
    const prediction = await this.predictTools(userQuery);
    const categories = new Set(prediction.categories);
    const selected = declarations.filter((declaration) => {
      const name = declaration.name ?? "";
      return ALWAYS_AVAILABLE_TOOLS.has(name) ||
        (TOOL_CATEGORY_BY_NAME[name] !== undefined && categories.has(TOOL_CATEGORY_BY_NAME[name]));
    });

    return {
      declarations: selected.length > 0 ? selected : declarations.filter((declaration) =>
        ALWAYS_AVAILABLE_TOOLS.has(declaration.name ?? "")
      ),
      prediction,
    };
  }
}

export const jitToolProtocol = new JITToolProtocol();


