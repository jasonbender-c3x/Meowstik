import { nanoid } from "nanoid";
import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, blob, index } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { chats } from "./chats";
import { SayVoiceIds, SayStyles } from "./constants";

// =============================================================================
// VOICE OUTPUT PARAMETER SCHEMA
// =============================================================================



/**
 * Say Parameters
 * Voice output tool with expressive speech synthesis
 * Uses Gemini 2.5 Flash TTS for high-quality audio generation
 * 
 * IMPORTANT: This is NON-BLOCKING and NON-TERMINATING
 * - Speech generation happens asynchronously/concurrently with other operations
 * - Calling this does not end your turn
 * - You can use say alongside other tool calls in the same response
 * - Always explicitly call end_turn when ready to return control to user
 */
export const sayParamsSchema = z.object({
  /** The text content to be spoken aloud */
  utterance: z.string().min(1, "Utterance cannot be empty"),
  
  /** Voice to use for speech synthesis (default: "Kore") */
  voice: z.enum(SayVoiceIds).optional().default("Kore"),
  
  /** Speaking style that affects emotional tone and delivery (default: "natural") */
  style: z.enum(SayStyles).optional().default("natural"),
  
  /** Language/region code for pronunciation (default: "en-US") */
  locale: z.string().optional().default("en-US"),
  
  /** Turn ID for tracking multi-turn voice conversations */
  conversationalTurnId: z.string().optional(),
});
export type SayParams = z.infer<typeof sayParamsSchema>;

/**
 * File Get Parameters
 * Read a file from filesystem or editor canvas
 */
export const fileGetParamsSchema = z.object({
  path: z.string().min(1, "Path is required"),
  encoding: z.enum(["utf8", "base64"]).optional().default("utf8"),
});
export type FileGetParams = z.infer<typeof fileGetParamsSchema>;

/**
 * File Put Parameters
 * Write/create a file to filesystem or editor canvas
 */
export const filePutParamsSchema = z.object({
  path: z.string().min(1, "Path is required"),
  content: z.string(),
  mimeType: z.string().optional(),
  permissions: z.string().optional().default("644"),
  summary: z.string().optional(),
});
export type FilePutParams = z.infer<typeof filePutParamsSchema>;

// ============================================================================
// SMS MESSAGES - Twilio Inbound SMS Storage
// ============================================================================

/**
 * SMS MESSAGES TABLE
 * ------------------
 * Stores inbound and outbound SMS messages from Twilio integration.
 * Used for tracking conversations via SMS and enabling AI responses.
 */
export const smsMessages = sqliteTable("sms_messages", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Twilio identifiers
  messageSid: text("message_sid").unique().notNull(), // Twilio's unique message ID
  accountSid: text("account_sid").notNull(), // Twilio account SID
  
  // Message content
  from: text("from").notNull(), // Sender phone number
  to: text("to").notNull(), // Recipient phone number
  body: text("body").notNull(), // Message content
  
  // Message metadata - using varchar with specific constraints for type safety
  direction: text("direction").notNull(), // "inbound" or "outbound"
  status: text("status").notNull(), // Twilio message status (received, sent, failed, etc.)
  numMedia: integer("num_media").default(0), // Number of media attachments
  mediaUrls: text("media_urls", { mode: "json" }), // Array of media URLs if present
  
  // Processing state
  processed: integer("processed", { mode: "boolean" }).default(false).notNull(), // Whether AI has processed this message
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }), // Link to chat if AI responded
  responseMessageSid: text("response_message_sid"), // SID of the response message we sent
  
  // Error tracking
  errorCode: integer("error_code"), // Twilio error code if any
  errorMessage: text("error_message"), // Error details
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  processedAt: integer("processed_at", { mode: "timestamp_ms" }), // When AI processed the message
});

export const insertSmsMessageSchema = createInsertSchema(smsMessages).omit({
  id: true,
  createdAt: true,
});
export type InsertSmsMessage = z.infer<typeof insertSmsMessageSchema>;
export type SmsMessage = typeof smsMessages.$inferSelect;
// =============================================================================
// TWILIO CONVERSATIONAL CALLING SYSTEM
// =============================================================================

/**
 * CALL CONVERSATIONS TABLE
 * -------------------------
 * Stores metadata and state for Twilio voice call conversations.
 * Enables multi-turn, AI-powered phone conversations with context preservation.
 * 
 * Each call conversation:
 * - Tracks caller info and call SID
 * - Maintains conversation state (active, completed, failed)
 * - Links to associated chat for full conversation history
 * - Records call duration and outcome
 */
export const callConversations = sqliteTable("call_conversations", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Twilio call identification
  callSid: text("call_sid").notNull().unique(), // Twilio call identifier
  fromNumber: text("from_number").notNull(), // Caller's phone number
  toNumber: text("to_number").notNull(), // Receiving number (our Twilio number)
  
  // Associated chat for conversation history
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  
  // Call state
  status: text("status").default("in_progress").notNull(), // in_progress, completed, failed, no_input
  
  // Conversation metadata
  turnCount: integer("turn_count").default(0).notNull(), // Number of speech turns
  currentContext: text("current_context"), // Last question asked or context
  
  // Recording and transcription
  recordingUrl: text("recording_url"), // URL to the full call recording
  recordingSid: text("recording_sid"), // Twilio recording identifier
  transcription: text("transcription"), // Full call transcription
  transcriptionStatus: text("transcription_status"), // pending, completed, failed
  
  // Timing
  startedAt: integer("started_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
  duration: integer("duration"), // Call duration in seconds
  
  // Error tracking
  errorMessage: text("error_message"),
  
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_call_conversations_sid").on(table.callSid),
  index("idx_call_conversations_status").on(table.status),
  index("idx_call_conversations_recording_sid").on(table.recordingSid),
]);

export const insertCallConversationSchema = createInsertSchema(callConversations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  endedAt: true,
});
export type InsertCallConversation = z.infer<typeof insertCallConversationSchema>;
export type CallConversation = typeof callConversations.$inferSelect;

/**
 * CALL TURNS TABLE
 * ----------------
 * Stores individual speech turns within a call conversation.
 * Each turn represents one user speech input and the AI's response.
 */
export const callTurns = sqliteTable("call_turns", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Link to parent conversation
  conversationId: text("conversation_id").references(() => callConversations.id, { onDelete: "cascade" }).notNull(),
  
  // Turn sequence
  turnNumber: integer("turn_number").notNull(), // Sequential turn number
  
  // User speech input
  userSpeech: text("user_speech"), // Transcribed user speech from Twilio
  speechConfidence: text("speech_confidence"), // Twilio confidence score (0.0-1.0) stored as text from webhook
  
  // AI response
  aiResponse: text("ai_response").notNull(), // AI-generated response text
  aiResponseAudio: text("ai_response_audio"), // TwiML or audio URL if custom TTS
  
  // Timing
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  duration: integer("duration"), // Turn duration in seconds
}, (table) => [
  index("idx_call_turns_conversation").on(table.conversationId),
  index("idx_call_turns_number").on(table.conversationId, table.turnNumber),
]);

export const insertCallTurnSchema = createInsertSchema(callTurns).omit({
  id: true,
  createdAt: true,
});
export type InsertCallTurn = z.infer<typeof insertCallTurnSchema>;
export type CallTurn = typeof callTurns.$inferSelect;

/**
 * VOICEMAILS TABLE
 * ----------------
 * Stores voicemail recordings and transcriptions from Twilio.
 * Each voicemail represents a recorded message left by a caller.
 */
export const voicemails = sqliteTable("voicemails", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Twilio identification
  recordingSid: text("recording_sid").notNull().unique(), // Twilio recording identifier
  callSid: text("call_sid"), // Associated call SID if available
  
  // Caller information
  fromNumber: text("from_number").notNull(), // Caller's phone number
  toNumber: text("to_number").notNull(), // Receiving number (our Twilio number)
  
  // Recording details
  recordingUrl: text("recording_url").notNull(), // URL to access the recording
  duration: integer("duration"), // Duration in seconds
  
  // Transcription
  transcription: text("transcription"), // Transcribed voicemail text
  transcriptionStatus: text("transcription_status"), // pending, completed, failed
  
  // Status
  heard: integer("heard", { mode: "boolean" }).default(false).notNull(), // Whether voicemail has been listened to
  heardAt: integer("heard_at", { mode: "timestamp_ms" }), // When it was marked as heard
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_voicemails_recording_sid").on(table.recordingSid),
  index("idx_voicemails_from_number").on(table.fromNumber),
  index("idx_voicemails_heard").on(table.heard),
]);

export const insertVoicemailSchema = createInsertSchema(voicemails).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertVoicemail = z.infer<typeof insertVoicemailSchema>;
export type Voicemail = typeof voicemails.$inferSelect;
