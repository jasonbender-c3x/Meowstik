import { nanoid } from "nanoid";
import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, blob, index } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./users";
import { chats, messages } from "./chats";
import { ToolTypes } from "./constants";

// =============================================================================
// STRUCTURED LLM OUTPUT SCHEMAS
// =============================================================================
/**
 * These Zod schemas define the expected structure of LLM responses.
 * The LLM must return output conforming to these schemas for proper
 * processing by the RAG dispatcher.
 */


/**
 * Tool Call Schema
 * Represents a single operation to be executed
 */
export const toolCallSchema = z.object({
  id: z.string(),
  type: z.enum([
    // ==========================================================================
    // V2 CORE PRIMITIVES (7 foundational tools)
    // These short names are the preferred interface; legacy names below are aliases
    // ==========================================================================
    "terminal",  // Non-interactive shell command (alias: terminal_execute)
    "get",       // Read file or URL (alias: get)
    "put",       // Write file (alias: put)
    "write",     // Output to chat window (alias: send_chat)
    "log",       // Append to log file (alias: append)
    "say",       // HD voice output (no alias needed)
    "soundboard", // Play a synthesized sound effect by name
    // ssh: persistent 2-way connection
    // Desktop computer use
    "computer_screenshot",
    "computer_click",
    "computer_type",
    "computer_key",
    "computer_scroll",
    "computer_move",
    "computer_wait",
    
    // ==========================================================================
    // LEGACY NAMES (maintained for backward compatibility)
    // ==========================================================================
    // Core

    // Chat output - primary tool for sending content to chat window
    "send_chat",
    // Turn control - terminates the agentic loop
    "end_turn",
    // Browser control - open URLs in new tabs
    "open_url",
    // File operations
    "get", "put",
    // Log operations
    "append",
    // Search & Scraping
    "google_search", "duckduckgo_search", "browser_scrape", "web_search",
    // File operations (aliases)
    "file_get", "file_put",
    // Database operations
    "db_tables", "db_query",
    // Gmail
    "gmail_list", "gmail_read", "gmail_send", "gmail_search",
    // Drive
    "drive_list", "drive_read", "drive_create", "drive_update", "drive_delete", "drive_search",
    // Calendar
    "calendar_list", "calendar_events", "calendar_create", "calendar_update", "calendar_delete",
    // Docs
    "docs_read", "docs_create", "docs_append", "docs_replace",
    // Sheets
    "sheets_read", "sheets_write", "sheets_append", "sheets_create", "sheets_clear",
    // Tasks
    "tasks_list", "tasks_get", "tasks_create", "tasks_update", "tasks_complete", "tasks_delete",
    // Terminal
    "terminal_execute",
    // Tavily deep research
    "tavily_search", "tavily_qna", "tavily_research",
    // Perplexity AI search
    "perplexity_search", "perplexity_quick", "perplexity_research", "perplexity_news",
    // Browserbase
    // "browserbase_load", "browserbase_screenshot", "browserbase_action",
    // GitHub
    "github_repos", "github_repo_get", "github_repo_search", "github_contents", 
    "github_file_read", "github_code_search", "github_issues", "github_issue_get",
    "github_issue_create", "github_issue_update", "github_issue_comment",
    "github_pulls", "github_pull_get", "github_commits", "github_user",
    // Queue (AI batch processing)
    "queue_create", "queue_batch", "queue_list", "queue_start",
    // Debug
    "debug_echo",
    // Contacts
    "contacts_list", "contacts_search", "contacts_get", "contacts_create", "contacts_update", "contacts_delete",
    // IONOS domain and DNS
    "ionos_domain_availability", "ionos_domain_recommendations",
    "ionos_dns_list_zones", "ionos_dns_get_zone", "ionos_dns_create_records",
    "ionos_dns_update_record", "ionos_dns_delete_record",
    "copilot_send_report",
    // Twilio SMS/Voice
    "sms_send", "sms_list", "call_make", "call_list",
    // Arduino/Hardware IoT
    "arduino_list_boards", "arduino_compile", "arduino_upload", 
    "arduino_create_sketch", "arduino_install_library", "arduino_search_libraries",
    // Chromecast / Smart home
    "cast",
    // Camera control
    "camera",
    // Legacy aliases used in tool-dispatcher
    "web_search", "file_get", "file_put",
    "db_tables", "db_query", "db_insert", "db_delete",
  ]),
  operation: z.string(),
  parameters: z.record(z.unknown()),
  priority: z.number().optional().default(0),
});
export type ToolCall = z.infer<typeof toolCallSchema>;

// =============================================================================
// CHAT OUTPUT PARAMETER SCHEMA
// =============================================================================

/**
 * Send Chat Parameters
 * The primary tool for sending content to the chat window
 * 
 * IMPORTANT: This is NON-TERMINATING - calling this does not end your turn.
 * You can call write multiple times within a single turn to provide
 * incremental updates as you work through multi-step operations.
 * 
 * Always explicitly call end_turn when you're ready to return control to the user.
 */
export const sendChatParamsSchema = z.object({
  content: z.string().min(1, "Content cannot be empty"),
});
export type SendChatParams = z.infer<typeof sendChatParamsSchema>;

export const copilotSendReportParamsSchema = z.object({
  title: z.string().min(5),
  summary: z.string().min(20),
  details: z.string().optional(),
  priority: z.enum(["low", "medium", "high"]).optional().default("medium"),
  files: z.array(z.string()).optional(),
});
export type CopilotSendReportParams = z.infer<typeof copilotSendReportParamsSchema>;

// =============================================================================
// BROWSER CONTROL PARAMETER SCHEMA
// =============================================================================

/**
 * Open URL Parameters
 * Tool for opening URLs in new browser tabs
 * The frontend handles this by executing window.open()
 */
export const openUrlParamsSchema = z.object({
  /** The URL to open in a new tab/window */
  url: z.string().url("Must be a valid URL"),
});
export type OpenUrlParams = z.infer<typeof openUrlParamsSchema>;

// =============================================================================
// VOICE OUTPUT PARAMETER SCHEMA
// =============================================================================

// =============================================================================
// GOOGLE WORKSPACE PARAMETER SCHEMAS
// =============================================================================

/** Gmail send parameters */
export const gmailSendParamsSchema = z.object({
  to: z.string().email(),
  subject: z.string(),
  body: z.string(),
  cc: z.string().email().optional(),
  bcc: z.string().email().optional(),
});
export type GmailSendParams = z.infer<typeof gmailSendParamsSchema>;

/** Gmail search parameters */
export const gmailSearchParamsSchema = z.object({
  query: z.string(),
  maxResults: z.number().optional().default(10),
});
export type GmailSearchParams = z.infer<typeof gmailSearchParamsSchema>;

/** Drive file parameters */
export const driveFileParamsSchema = z.object({
  fileId: z.string().optional(),
  name: z.string().optional(),
  content: z.string().optional(),
  mimeType: z.string().optional(),
  folderId: z.string().optional(),
});
export type DriveFileParams = z.infer<typeof driveFileParamsSchema>;

/** Drive search parameters */
export const driveSearchParamsSchema = z.object({
  query: z.string(),
  maxResults: z.number().optional().default(10),
});
export type DriveSearchParams = z.infer<typeof driveSearchParamsSchema>;

/** Calendar event parameters */
export const calendarEventParamsSchema = z.object({
  calendarId: z.string().optional().default("primary"),
  eventId: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  start: z.string().optional(), // ISO datetime
  end: z.string().optional(), // ISO datetime
  attendees: z.array(z.string().email()).optional(),
  location: z.string().optional(),
});
export type CalendarEventParams = z.infer<typeof calendarEventParamsSchema>;

/** Docs operation parameters */
export const docsParamsSchema = z.object({
  documentId: z.string().optional(),
  title: z.string().optional(),
  text: z.string().optional(),
  findText: z.string().optional(),
  replaceText: z.string().optional(),
});
export type DocsParams = z.infer<typeof docsParamsSchema>;

/** Sheets operation parameters */
export const sheetsParamsSchema = z.object({
  spreadsheetId: z.string().optional(),
  title: z.string().optional(),
  range: z.string().optional(),
  values: z.array(z.array(z.unknown())).optional(),
});
export type SheetsParams = z.infer<typeof sheetsParamsSchema>;

/** Tasks operation parameters */
export const tasksParamsSchema = z.object({
  taskListId: z.string().optional(),
  taskId: z.string().optional(),
  title: z.string().optional(),
  notes: z.string().optional(),
  due: z.string().optional(), // ISO date
});
export type TasksParams = z.infer<typeof tasksParamsSchema>;

// =============================================================================
// WEB SEARCH PARAMETER SCHEMA
// =============================================================================

/** Web search parameters using Google Custom Search API */
export const webSearchParamsSchema = z.object({
  query: z.string(),
  maxTokens: z.number().optional().default(1024),
  searchRecency: z.enum(["day", "week", "month", "year"]).optional(),
  domains: z.array(z.string()).optional(),
});
export type WebSearchParams = z.infer<typeof webSearchParamsSchema>;

/** Google Custom Search parameters (fast, requires API key) */
export const googleSearchParamsSchema = z.object({
  query: z.string(),
  maxResults: z.number().optional().default(10),
  searchRecency: z.enum(["day", "week", "month", "year"]).optional(),
  domains: z.array(z.string()).optional(),
});
export type GoogleSearchParams = z.infer<typeof googleSearchParamsSchema>;

/** DuckDuckGo search parameters (free, no API key needed) */
export const duckduckgoSearchParamsSchema = z.object({
  query: z.string(),
  maxResults: z.number().optional().default(10),
});
export type DuckDuckGoSearchParams = z.infer<typeof duckduckgoSearchParamsSchema>;

/** Browser scrape parameters (Playwright-based for JS-heavy sites) */
export const browserScrapeParamsSchema = z.object({
  url: z.string().url(),
  timeout: z.number().optional().default(30000),
});
export type BrowserScrapeParams = z.infer<typeof browserScrapeParamsSchema>;

/** HTTP GET parameters for direct web requests */
export const httpGetParamsSchema = z.object({
  url: z.string().url(),
  headers: z.record(z.string()).optional(),
  params: z.record(z.string()).optional(),
  timeout: z.number().optional().default(30000),
});
export type HttpGetParams = z.infer<typeof httpGetParamsSchema>;

/** HTTP POST parameters for direct web requests */
export const httpPostParamsSchema = z.object({
  url: z.string().url(),
  headers: z.record(z.string()).optional(),
  body: z.union([z.string(), z.record(z.unknown())]),
  timeout: z.number().optional().default(30000),
});
export type HttpPostParams = z.infer<typeof httpPostParamsSchema>;

/** HTTP PUT parameters for direct web requests */
export const httpPutParamsSchema = z.object({
  url: z.string().url(),
  headers: z.record(z.string()).optional(),
  body: z.union([z.string(), z.record(z.unknown())]),
  timeout: z.number().optional().default(30000),
});
export type HttpPutParams = z.infer<typeof httpPutParamsSchema>;

/**
 * File Operation Schema
 * Defines a file to be created, replaced, or appended
 * 
 * PROTOCOL:
 * - mimeType: Indicates file type (e.g. "text/javascript", "text/plain")
 * - path: File location; if starts with "editor:" → save to Monaco editor canvas
 * - filename.ext: Full filename with extension
 * - permissions: Unix-style permissions (octal string, e.g. "644")
 * - summary: Short description of file purpose/changes
 * - content: File content
 * - encoding: How content is encoded (utf8 or base64)
 */
export const fileOperationSchema = z.object({
  action: z.enum(["create", "replace", "append"]),
  filename: z.string(),
  path: z.string(),
  mimeType: z.string().optional(),
  permissions: z.string().optional().default("644"),
  summary: z.string().optional(),
  content: z.string(),
  encoding: z.enum(["utf8", "base64"]).default("utf8"),
});
export type FileOperation = z.infer<typeof fileOperationSchema>;

/**
 * Binary File Operation Schema
 * For creating binary files from base64 encoded content
 * 
 * PROTOCOL:
 * - mimeType: Required for binary files (e.g. "image/png", "application/pdf")
 * - path: File location; if starts with "editor:" → save to Monaco editor canvas
 * - filename.ext: Full filename with extension
 * - permissions: Unix-style permissions (octal string, e.g. "644")
 * - summary: Short description of file purpose/changes
 * - base64Content: Binary content as base64 string
 */
export const binaryFileOperationSchema = z.object({
  action: z.enum(["create", "replace"]),
  filename: z.string(),
  path: z.string(),
  mimeType: z.string(),
  permissions: z.string().optional().default("644"),
  summary: z.string().optional(),
  base64Content: z.string(),
});
export type BinaryFileOperation = z.infer<typeof binaryFileOperationSchema>;

/**
 * Autoexec Script Schema
 * Special file that can be executed with elevated permissions
 */
export const autoexecSchema = z.object({
  filename: z.literal("autoexec.666"),
  content: z.string(),
  requiresSudo: z.boolean().default(false),
  sshTarget: z.string().optional(),
  timeout: z.number().optional().default(30000),
});
export type AutoexecScript = z.infer<typeof autoexecSchema>;

/**
 * Complete Structured LLM Response Schema
 * LLM returns toolCalls array - all output goes through tools (write, say, put, etc.)
 */
export const structuredLLMResponseSchema = z.object({
  toolCalls: z.array(toolCallSchema).optional().default([]),
  metadata: z.object({
    processingTime: z.number().optional(),
    modelUsed: z.string().optional(),
    tokenCount: z.number().optional(),
  }).optional(),
});
export type StructuredLLMResponse = z.infer<typeof structuredLLMResponseSchema>;

// =============================================================================
// DOCUMENT CHUNKS SYSTEM (RAG)
// =============================================================================
/**
 * DOCUMENT CHUNKS TABLE
 * ---------------------
 * Stores chunked documents with their vector embeddings for semantic search.
 * Used in the RAG (Retrieval Augmented Generation) pipeline.
 * 
 * When a document is uploaded:
 * 1. It's split into semantic chunks (paragraphs, sections)
 * 2. Each chunk is embedded using Gemini's embedding model
 * 3. Chunks are stored with their embeddings for later retrieval
 * 4. On query, relevant chunks are found via vector similarity search
 */
// Document Chunks table removed
// export const documentChunks = sqliteTable("document_chunks", { ... });

// export const insertDocumentChunkSchema = ...;
// export type InsertDocumentChunk = ...;
// export type DocumentChunk = ...;

// =============================================================================
// GOOGLE OAUTH TOKENS
// =============================================================================
/**
 * GOOGLE OAUTH TOKENS TABLE
 * -------------------------
 * Stores Google OAuth2 tokens for persistent authentication.
 * Uses a singleton pattern (id = 'default') for single-user app.
 */
export const googleOAuthTokens = sqliteTable("google_oauth_tokens", {
  id: text("id").primaryKey().default("default"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  expiryDate: integer("expiry_date"),
  tokenType: text("token_type"),
  scope: text("scope"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertGoogleOAuthTokensSchema = createInsertSchema(googleOAuthTokens).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertGoogleOAuthTokens = z.infer<typeof insertGoogleOAuthTokensSchema>;
export type GoogleOAuthTokens = typeof googleOAuthTokens.$inferSelect;


/**
 * Helper function to generate a chat filename with timestamp
 */
// =============================================================================
// RESPONSE PARSING HELPERS
// =============================================================================

/**
 * Extract JSON from LLM response that may contain markdown code blocks
 */
export function extractJsonFromResponse(response: string): string | null {
  // Try to find JSON in code blocks first
  const jsonBlockMatch = response.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonBlockMatch) {
    return jsonBlockMatch[1].trim();
  }
  
  // Try to find raw JSON object
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    return jsonMatch[0];
  }
  
  return null;
}

/**
 * Parse structured LLM response with fallback for plain text
 */
export function parseStructuredResponse(response: string): StructuredLLMResponse | null {
  const jsonStr = extractJsonFromResponse(response);
  if (!jsonStr) {
    return null;
  }
  
  try {
    const parsed = JSON.parse(jsonStr);
    const result = structuredLLMResponseSchema.safeParse(parsed);
    if (result.success) {
      return result.data;
    }
    console.error("Schema validation failed:", JSON.stringify(result.error.errors, null, 2));
    
    // Try to extract toolCalls even if full validation fails
    if (Array.isArray(parsed?.toolCalls)) {
      console.log("Extracting toolCalls from partially valid response");
      return {
        toolCalls: parsed.toolCalls,
      };
    }
    
    return null;
  } catch (e) {
    console.error("JSON parse error:", e);
    return null;
  }
}

/**
 * Create a fallback structured response when LLM returns plain text
 * Plain text is converted to a write tool call followed by implicit end_turn
 */
export function createFallbackResponse(plainText: string): StructuredLLMResponse {
  return {
    toolCalls: [{
      id: "fallback_chat",
      type: "write" as const,
      operation: "respond",
      parameters: { content: plainText },
      priority: 0,
    }],
  };
}

/**
 * Check if response appears to be structured JSON
 */
export function isStructuredResponse(response: string): boolean {
  const trimmed = response.trim();
  return (
    trimmed.startsWith("{") ||
    trimmed.startsWith("```json") ||
    trimmed.includes('"toolCalls"')
  );
}

// =============================================================================
// LOG PARSER TABLES
// =============================================================================

// Conversation Sources and Ingestion Jobs tables removed
// export const conversationSources = sqliteTable("conversation_sources", { ... });
// export const insertConversationSourceSchema = ...;
// export type InsertConversationSource = ...;

// export const ingestionJobs = sqliteTable("ingestion_jobs", { ... });
// export const insertIngestionJobSchema = ...;
// export type InsertIngestionJob = ...;


// Extracted Knowledge table removed
// export const extractedKnowledge = sqliteTable("extracted_knowledge", { ... });
// export const insertExtractedKnowledgeSchema = ...;
// export type InsertExtractedKnowledge = ...;

// =============================================================================
// KNOWLEDGE PIPELINE TABLES (Multimodal Ingestion/Retrieval)
// =============================================================================



// Entities and Entity Mentions tables removed
// export const entities = sqliteTable("entities", { ... });
// export const insertEntitySchema = ...;
// export type InsertEntity = ...;

// export const entityMentions = sqliteTable("entity_mentions", { ... });
// export const insertEntityMentionSchema = ...;
// export type InsertEntityMention = ...;


// Knowledge Embeddings table removed
// export const knowledgeEmbeddings = sqliteTable("knowledge_embeddings", { ... });
// export const insertKnowledgeEmbeddingSchema = ...;
// export type InsertKnowledgeEmbedding = ...;








/**
 * KERNELS TABLE
 * -------------
 * The Kernel is a version-controlled AI configuration that stores the model's
 * personality, directives, and learned behaviors. This is the heart of the
 * self-evolving AI system described in the vision documentation.
 * 
 * Key concept: "Self-awareness is achieved by saving the state of the stateless"
 * 
 * Each kernel version captures:
 * - Core directives (what the AI should always do)
 * - Personality traits (how the AI should communicate)
 * - Learned behaviors (patterns discovered through interaction)
 * - User preferences (remembered from past sessions)
 * 
 * The kernel is injected into the system prompt at the start of each session,
 * allowing the AI to maintain continuity across conversations.
 */




// =============================================================================
// =============================================================================
// SSH HOST MANAGEMENT
// For AI-driven remote server connections
// =============================================================================

/**
 * SSH HOSTS TABLE
 * ---------------
 * Stores SSH connection profiles for remote servers.
 * The AI can generate keys, add hosts, and establish connections.
 */
export const sshHosts = sqliteTable("ssh_hosts", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Connection details
  alias: text("alias").notNull().unique(), // User-friendly name (e.g., "my-server")
  hostname: text("hostname").notNull(), // IP or domain
  port: integer("port").default(22).notNull(),
  username: text("username").notNull(),
  
  // Authentication - references a secret or env var by name
  keySecretName: text("key_secret_name"), // Name of secret storing private key
  passwordSecretName: text("password_secret_name"), // Alternative: password auth
  
  // Connection state
  lastConnected: integer("last_connected", { mode: "timestamp_ms" }),
  lastError: text("last_error"),
  
  // Metadata
  description: text("description"),
  tags: text("tags", { mode: "json" }).$type<string[]>(), // For categorization
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertSshHostSchema = createInsertSchema(sshHosts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastConnected: true,
  lastError: true,
});
export type InsertSshHost = z.infer<typeof insertSshHostSchema>;
export type SshHost = typeof sshHosts.$inferSelect;

/**
 * SSH KEYS TABLE
 * --------------
 * Stores SSH key pair metadata (public keys only - private keys go to secrets).
 */
export const sshKeys = sqliteTable("ssh_keys", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  name: text("name").notNull().unique(), // Key pair name
  publicKey: text("public_key").notNull(), // The public key content
  privateKeySecretName: text("private_key_secret_name").notNull(), // Reference to secret/env var
  
  keyType: text("key_type").default("ed25519").notNull(), // ed25519, rsa, etc.
  fingerprint: text("fingerprint"), // SSH key fingerprint
  
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertSshKeySchema = createInsertSchema(sshKeys).omit({
  id: true,
  createdAt: true,
});
export type InsertSshKey = z.infer<typeof insertSshKeySchema>;
export type SshKey = typeof sshKeys.$inferSelect;









// =============================================================================
// LLM INTERACTION CAPTURE TABLE
// =============================================================================

/**
 * LLM_INTERACTIONS TABLE
 * ----------------------
 * Stores complete LLM input/output data for debugging and visualization.
 * Captures all prompts, tool calls, results, and responses for analysis.
 * 
 * PURPOSE:
 * - Debugging: Inspect what the LLM sees and generates
 * - Visualization: Show agent thought process and tool usage
 * - Analysis: Track patterns, errors, and performance
 * - Audit: Historical record of all LLM interactions
 * 
 * DATA RETENTION:
 * Consider implementing retention policies to manage database size:
 * - Archive/delete interactions older than 30 days
 * - Keep only error cases or flagged interactions long-term
 * - Compress large payloads (systemPrompt, rawResponse) if needed
 */
export const llmInteractions = sqliteTable("llm_interactions", {
  /**
   * Primary key - Auto-generated UUID
   */
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  /**
   * Reference to the chat this interaction belongs to
   * Nullable because some LLM interactions may not be tied to a chat
   */
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  
  /**
   * Reference to the specific message that triggered this interaction
   * Links to the user message that initiated the LLM call
   */
  messageId: text("message_id").references(() => messages.id, { onDelete: "cascade" }),
  
  /**
   * User ID - for data isolation and filtering
   * NULL for guest users
   */
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // INPUT DATA - What went into the LLM
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  /**
   * The complete system prompt/instruction sent to the LLM
   * Includes core directives, personality, tools, and RAG context
   */
  systemPrompt: text("system_prompt"),
  
  /**
   * The user's message/query
   */
  userMessage: text("user_message"),
  
  /**
   * Conversation history sent as context
   * Stored as JSONB for efficient querying and indexing
   */
  conversationHistory: text("conversation_history", { mode: "json" }).$type<Array<{ role: string; content: string }>>(),
  
  /**
   * Attachments included with the message
   * File metadata only (not full content to save space)
   */
  attachments: text("attachments", { mode: "json" }).$type<Array<{ type: string; filename?: string; mimeType?: string; size?: number }>>(),
  

  /**
   * Files injected into the prompt
   */
  injectedFiles: text("injected_files", { mode: "json" }).$type<Array<{ filename: string; content: string; mimeType?: string }>>(),
  
  /**
   * JSON data injected into the prompt
   */
  injectedJson: text("injected_json", { mode: "json" }).$type<Array<{ name: string; data: unknown }>>(),
  
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // OUTPUT DATA - What the LLM generated
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  /**
   * Raw response from the LLM (includes function calls, thinking, etc.)
   */
  rawResponse: text("raw_response"),
  
  /**
   * Clean content extracted from response (prose only, no tool JSON)
   */
  cleanContent: text("clean_content"),
  
  /**
   * Parsed tool calls from the response
   */
  parsedToolCalls: text("parsed_tool_calls", { mode: "json" }).$type<unknown[]>(),
  
  /**
   * Results from executing tool calls
   */
  toolResults: text("tool_results", { mode: "json" }).$type<Array<{ 
    toolId: string; 
    type: string; 
    success: boolean; 
    result?: unknown; 
    error?: string 
  }>>(),
  
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // METADATA - Performance and model info
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  /**
   * Model used for this interaction (e.g., "gemini-3-flash-preview", "gemini-3.1-pro-preview")
   */
  model: text("model"),
  
  /**
   * Duration of the LLM call in milliseconds
   */
  durationMs: integer("duration_ms"),
  
  /**
   * Token usage estimate or actual count
   */
  tokenEstimate: text("token_estimate", { mode: "json" }).$type<{
    inputTokens: number;
    outputTokens: number;
  }>(),
  
  /**
   * Error information if the interaction failed
   */
  error: text("error"),
  
  /**
   * Status of the interaction
   */
  status: text("status").notNull().default("success"),
  
  /**
   * Timestamp when this interaction occurred
   */
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

// Create insert schema for LLM interactions
export const insertLlmInteractionSchema = createInsertSchema(llmInteractions).omit({
  id: true,
  createdAt: true,
});

export type InsertLlmInteraction = z.infer<typeof insertLlmInteractionSchema>;
export type LlmInteraction = typeof llmInteractions.$inferSelect;
