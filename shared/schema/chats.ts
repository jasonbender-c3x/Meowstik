import { nanoid } from "nanoid";
import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, blob, index } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./users";

/**
 * CHATS TABLE
 * -----------
 * Stores metadata for each chat conversation in the application.
 * 
 * A chat represents a complete conversation session between the user
 * and the AI assistant. Each chat can contain multiple messages.
 * 
 * COLUMNS:
 * - id: Unique identifier (UUID) generated automatically by PostgreSQL
 * - title: Display name for the chat, shown in the sidebar
 * - createdAt: Timestamp when the chat was first created
 * - updatedAt: Timestamp when the chat was last modified (new message added)
 * 
 * USAGE EXAMPLE:
 * ```typescript
 * const newChat = await storage.createChat({ title: "My New Chat" });
 * const allChats = await storage.getChats(); // Returns Chat[]
 * ```
 */
export const chats = sqliteTable("chats", {
  /**
   * Primary key - Auto-generated UUID using PostgreSQL's gen_random_uuid()
   * UUIDs are used instead of sequential integers for:
   * - Better security (IDs are not guessable)
   * - Easier data migration and replication
   * - No collision issues in distributed systems
   */
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  /**
   * Human-readable title for the chat conversation
   * Displayed in the sidebar navigation and chat header
   * Cannot be null - every chat must have a title
   */
  title: text("title").notNull(),
  
  /**
   * User ID - Foreign key reference to users table
   * NULL for guest (unauthenticated) conversations
   * Used for data isolation and user-specific chat history
   * 
   * CLEANUP STRATEGY:
   * Guest chats (userId = null) should be periodically cleaned up to prevent
   * database bloat. Recommended approach:
   * - Implement a cron job to delete guest chats older than 7 days
   * - Cascade delete will automatically remove associated messages and chunks
   * - No orphaned records since guest chats don't reference users table
   */
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  
  /**
   * Guest flag - Indicates if this is a guest conversation
   * Guest conversations:
   * - Are isolated in a separate "guest bucket"
   * - Have access to limited, safe tools only
   * - Should be periodically cleaned up (see userId documentation)
   * - Use GUEST_USER_ID constant for identification
   */
  isGuest: integer("is_guest", { mode: "boolean" }).default(false).notNull(),
  
  /**
   * Timestamp when this chat was first created
   * Automatically set by PostgreSQL using defaultNow()
   * Used for sorting chats chronologically
   */
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  
  /**
   * Timestamp when this chat was last updated
   * Updated whenever a new message is added to the chat
   * Used for sorting chats by "most recent activity"
   */
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const thoughtSources = sqliteTable("thought_sources", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const thoughtItems = sqliteTable("thought_items", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sourceId: text("source_id").notNull().references(() => thoughtSources.id, { onDelete: "cascade" }),
  bucket: text("bucket").notNull(),
  content: text("content").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [index("thought_items_user_idx").on(table.userId)]);

/**
 * MESSAGES TABLE
 * --------------
 * Stores individual messages within chat conversations.
 * 
 * Each message belongs to exactly one chat (enforced by foreign key).
 * Messages can be from either the user or the AI assistant.
 * 
 * COLUMNS:
 * - id: Unique identifier (UUID) for the message
 * - chatId: Foreign key linking to the parent chat
 * - role: Who sent the message ("user" or "ai")
 * - content: The actual text content of the message (supports markdown)
 * - createdAt: When the message was sent
 * 
 * CASCADE DELETE:
 * When a chat is deleted, all its messages are automatically deleted too.
 * This ensures no orphaned messages exist in the database.
 * 
 * USAGE EXAMPLE:
 * ```typescript
 * await storage.addMessage({
 *   chatId: "chat-uuid",
 *   role: "user",
 *   content: "Hello, AI!"
 * });
 * ```
 */
export const messages = sqliteTable("messages", {
  /**
   * Primary key - Auto-generated UUID for each message
   * Ensures globally unique identification of every message
   */
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  /**
   * Foreign key reference to the parent chat
   * - Links each message to its conversation
   * - CASCADE DELETE: Messages are deleted when their chat is deleted
   * - NOT NULL: Every message must belong to a chat
   */
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }).notNull(),
  
  /**
   * Identifies the sender of the message
   * Valid values:
   * - "user": Message sent by the human user
   * - "ai": Message generated by the AI assistant
   * Used for styling and conversation history reconstruction
   */
  role: text("role").notNull(),
  
  /**
   * The actual text content of the message
   * Supports markdown formatting for rich text display
   * Can be any length (PostgreSQL text type has no practical limit)
   */
  content: text("content").notNull(),
  
  /**
   * Timestamp when this message was created/sent
   * Used for chronological ordering of messages within a chat
   */
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  
  /**
   * Optional JSON metadata for AI messages
   * Stores tool results, file operations, autoexec results, etc.
   */
  metadata: text("metadata", { mode: "json" }),
  
  /**
   * Full Gemini API content object for model responses
   * Stores the complete Content object including thought_signature
   * This preserves the model's reasoning state for multi-turn function calling
   * See: https://cloud.google.com/vertex-ai/generative-ai/docs/thought-signatures
   */
  geminiContent: text("gemini_content", { mode: "json" }),
});

/**
 * ZOD VALIDATION SCHEMAS
 * ----------------------
 * These schemas are used to validate incoming data before database insertion.
 * They automatically derive validation rules from the Drizzle table definitions.
 * 
 * The .omit() method removes auto-generated fields that should not be
 * provided by the client (like id and timestamps).
 */

/**
 * Schema for validating new chat creation requests
 * Excludes: id (auto-generated), createdAt/updatedAt (auto-set)
 * Requires: title
 */
export const insertChatSchema = createInsertSchema(chats).omit({ 
  id: true, 
  createdAt: true, 
  updatedAt: true 
});

/**
 * Schema for validating new message creation requests
 * Excludes: id (auto-generated), createdAt (auto-set)
 * Requires: chatId, role, content
 */
export const insertMessageSchema = createInsertSchema(messages).omit({ 
  id: true, 
  createdAt: true 
});

/**
 * TYPESCRIPT TYPES
 * ----------------
 * These types are derived from the schemas and used throughout the application
 * to ensure type safety when working with chat and message data.
 */

/**
 * Type for creating a new chat - only includes fields the client should provide
 * Example: { title: "New Conversation" }
 */
export type InsertChat = z.infer<typeof insertChatSchema>;

/**
 * Type for creating a new message - only includes fields the client should provide
 * Example: { chatId: "uuid", role: "user", content: "Hello" }
 */
export type InsertMessage = z.infer<typeof insertMessageSchema>;

/**
 * Complete Chat type as returned from the database
 * Includes all fields: id, title, createdAt, updatedAt
 */
export type Chat = typeof chats.$inferSelect;

/**
 * Complete Message type as returned from the database
 * Includes all fields: id, chatId, role, content, createdAt
 */
export type Message = typeof messages.$inferSelect;

// =============================================================================
// ATTACHMENT SYSTEM
// =============================================================================
/**
 * ATTACHMENTS TABLE
 * -----------------
 * Stores file attachments, screenshots, and voice transcripts associated with messages.
 * 
 * Attachment types:
 * - "file": User-uploaded files (documents, images, etc.)
 * - "screenshot": Screen captures taken via the capture button
 * - "voice_transcript": Transcribed voice input text
 * 
 * Binary data is stored as base64 for simplicity and portability.
 */
export const attachments = sqliteTable("attachments", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  messageId: text("message_id").references(() => messages.id, { onDelete: "cascade" }),
  draftId: text("draft_id").references(() => drafts.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // "file" | "screenshot" | "voice_transcript"
  filename: text("filename").notNull(),
  mimeType: text("mime_type"),
  size: integer("size"), // File size in bytes
  content: text("content"), // Base64 encoded content or text
  path: text("path"), // Optional file path for created files
  permissions: text("permissions"), // Unix permission string (e.g., "755")
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertAttachmentSchema = createInsertSchema(attachments).omit({
  id: true,
  createdAt: true,
});
export type InsertAttachment = z.infer<typeof insertAttachmentSchema>;
export type Attachment = typeof attachments.$inferSelect;

export const recallDocuments = sqliteTable(
  "recall_documents",
  {
    id: text("id").primaryKey().$defaultFn(() => nanoid()),
    sourceKey: text("source_key").notNull(),
    userId: text("user_id").notNull(),
    chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    title: text("title"),
    role: text("role"),
    content: text("content").notNull(),
    metadata: text("metadata", { mode: "json" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  },
  (table) => ({
    sourceKeyIdx: index("recall_documents_source_key_idx").on(table.sourceKey),
    userChatIdx: index("recall_documents_user_chat_idx").on(table.userId, table.chatId),
    sourceIdx: index("recall_documents_source_idx").on(table.sourceType, table.sourceId),
  }),
);

export const insertRecallDocumentSchema = createInsertSchema(recallDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertRecallDocument = z.infer<typeof insertRecallDocumentSchema>;
export type RecallDocument = typeof recallDocuments.$inferSelect;

export const recallChunks = sqliteTable(
  "recall_chunks",
  {
    id: text("id").primaryKey().$defaultFn(() => nanoid()),
    documentId: text("document_id")
      .references(() => recallDocuments.id, { onDelete: "cascade" })
      .notNull(),
    sourceKey: text("source_key").notNull(),
    userId: text("user_id").notNull(),
    chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  },
  (table) => ({
    documentIdx: index("recall_chunks_document_idx").on(table.documentId),
    sourceKeyIdx: index("recall_chunks_source_key_idx").on(table.sourceKey),
    userChatIdx: index("recall_chunks_user_chat_idx").on(table.userId, table.chatId),
  }),
);

export const insertRecallChunkSchema = createInsertSchema(recallChunks).omit({
  id: true,
  createdAt: true,
});
export type InsertRecallChunk = z.infer<typeof insertRecallChunkSchema>;
export type RecallChunk = typeof recallChunks.$inferSelect;

// =============================================================================
// DRAFT PROMPTS SYSTEM
// =============================================================================
/**
 * DRAFTS TABLE
 * ------------
 * Stores in-progress message drafts before they are submitted.
 * 
 * A draft contains:
 * - The user's typed text input
 * - References to attached files and screenshots
 * - Voice transcript accumulations
 * 
 * When submitted, the draft is assembled into a complete prompt
 * and sent to the RAG backend.
 */
export const drafts = sqliteTable("drafts", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }).notNull(),
  textContent: text("text_content").default(""),
  voiceTranscript: text("voice_transcript").default(""),
  status: text("status").default("active").notNull(), // "active" | "submitted" | "cancelled"
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertDraftSchema = createInsertSchema(drafts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertDraft = z.infer<typeof insertDraftSchema>;
export type Draft = typeof drafts.$inferSelect;


// =============================================================================
// FEEDBACK SYSTEM - User feedback on AI responses for evolution
// =============================================================================
/**
 * FEEDBACK TABLE
 * --------------
 * Stores user feedback on AI responses. This is the backbone for the evolution
 * system - feedback is analyzed to generate improvements via GitHub PRs.
 */
export const feedback = sqliteTable("feedback", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  messageId: text("message_id").references(() => messages.id, { onDelete: "cascade" }),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  rating: text("rating"), // "positive" | "negative" | null
  categories: text("categories", { mode: "json" }), // { accuracy, helpfulness, clarity, completeness }
  likedAspects: text("liked_aspects", { mode: "json" }).$type<string[]>(),
  dislikedAspects: text("disliked_aspects", { mode: "json" }).$type<string[]>(),
  freeformText: text("freeform_text"),
  promptSnapshot: text("prompt_snapshot"), // Full prompt at time of response
  responseSnapshot: text("response_snapshot"), // Full AI response
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }), // Set when feedback is submitted to GitHub PR
});

export const insertFeedbackSchema = createInsertSchema(feedback).omit({
  id: true,
  createdAt: true,
  submittedAt: true,
});
export type InsertFeedback = z.infer<typeof insertFeedbackSchema>;
export type Feedback = typeof feedback.$inferSelect;

// =============================================================================
// LLM USAGE TRACKING - Token usage logging for all LLM calls
// =============================================================================
/**
 * LLM_USAGE TABLE
 * ---------------
 * Logs every LLM API call with token counts for monitoring and cost tracking.
 * Captures input tokens, output tokens, model used, and timing information.
 */
/**
 * GEMINI_CACHES TABLE
 * --------------------
 * Tracks transient context caches created in Gemini for token optimization.
 * Caches are created at the start of a turn and deleted after the agentic loop.
 */
export const geminiCaches = sqliteTable("gemini_caches", {
  id: text("id").primaryKey(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }).notNull(),
  messageId: text("message_id").notNull(),
  cacheName: text("cache_name").notNull(), // The unique ID from Gemini API
  contentHash: text("content_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertGeminiCacheSchema = createInsertSchema(geminiCaches).omit({
  createdAt: true,
});
export type InsertGeminiCache = z.infer<typeof insertGeminiCacheSchema>;
export type GeminiCache = typeof geminiCaches.$inferSelect;

export const llmUsage = sqliteTable("llm_usage", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  messageId: text("message_id").references(() => messages.id, { onDelete: "cascade" }),
  model: text("model").notNull(), // e.g., "gemini-3-flash-preview-exp"
  promptTokens: integer("prompt_tokens").notNull(), // Input tokens
  completionTokens: integer("completion_tokens").notNull(), // Output tokens
  totalTokens: integer("total_tokens").notNull(), // Total tokens
  durationMs: integer("duration_ms"), // Request duration in milliseconds
  metadata: text("metadata", { mode: "json" }), // Additional metadata (e.g., thoughtsTokenCount for thinking models)
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertLlmUsageSchema = createInsertSchema(llmUsage).omit({
  id: true,
  createdAt: true,
});
export type InsertLlmUsage = z.infer<typeof insertLlmUsageSchema>;
export type LlmUsage = typeof llmUsage.$inferSelect;

export function generateChatFilename(): string {
  const now = new Date();
  const timestamp = now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  return `Chat-${timestamp}.txt`;
}

// =============================================================================
// CONVERSATION SUMMARIES - Compressed summaries for pattern analysis
// =============================================================================
/**
 * CONVERSATION_SUMMARIES TABLE
 * ----------------------------
 * Stores AI-generated summaries of conversations produced by the Summarization
 * Engine. These summaries feed into the Evolution Engine's pattern analysis
 * to generate self-improvement suggestions.
 */
export const conversationSummaries = sqliteTable("conversation_summaries", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  summary: text("summary").notNull(),
  keyTopics: text("key_topics", { mode: "json" }).$type<string[]>(),
  sentiment: text("sentiment"), // "positive" | "neutral" | "negative"
  modelUsed: text("model_used"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertConversationSummarySchema = createInsertSchema(conversationSummaries).omit({
  id: true,
  createdAt: true,
});
export type InsertConversationSummary = z.infer<typeof insertConversationSummarySchema>;
export type ConversationSummaryRecord = typeof conversationSummaries.$inferSelect;
