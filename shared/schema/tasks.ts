import { nanoid } from "nanoid";
import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, blob, index } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./users";
import { chats, messages } from "./chats";

// =============================================================================
// TOOL TASKS SYSTEM
// =============================================================================
/**
 * TOOL TASKS TABLE
 * ----------------
 * Stores individual tool operations to be executed by the system.
 * 
 * Tool types:
 * - "api_call": External API requests
 * - "file_create": Create new text file
 * - "file_replace": Replace existing file content
 * - "append": Append to existing file
 * - "binary_create": Create binary file from base64
 * - "search": Search operations
 * - "autoexec": Execute script with elevated permissions
 * 
 * Execution status tracks the lifecycle of each task.
 */
export const toolTasks = sqliteTable("tool_tasks", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  messageId: text("message_id").references(() => messages.id, { onDelete: "cascade" }).notNull(),
  taskType: text("task_type").notNull(),
  payload: text("payload", { mode: "json" }).notNull(), // Task parameters as JSONB
  status: text("status").default("pending").notNull(), // "pending" | "running" | "completed" | "failed"
  result: text("result", { mode: "json" }), // Execution result as JSONB
  error: text("error"), // Error message if failed
  executedAt: integer("executed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertToolTaskSchema = createInsertSchema(toolTasks).omit({
  id: true,
  createdAt: true,
  executedAt: true,
});
export type InsertToolTask = z.infer<typeof insertToolTaskSchema>;
export type ToolTask = typeof toolTasks.$inferSelect;

// =============================================================================
// TOOL CALL LOGS SYSTEM - Real-time tool call tracking for UI bubbles
// =============================================================================
/**
 * TOOL CALL LOGS TABLE
 * --------------------
 * Stores recent tool call executions for display as real-time bubbles in chat.
 * Limited to 10 most recent tool calls per chat to prevent bloat.
 * 
 * Lifecycle:
 * - Created when tool call starts (status: "pending")
 * - Updated when tool completes (status: "success" or "failure")
 * - Old entries automatically pruned when new ones are added (keep last 10 per chat)
 */
export const toolCallLogs = sqliteTable("tool_call_logs", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }).notNull(),
  messageId: text("message_id").references(() => messages.id, { onDelete: "cascade" }),
  
  // Tool identification
  toolCallId: text("tool_call_id").notNull(), // Unique ID for this specific tool call
  toolType: text("tool_type").notNull(), // Type of tool (e.g., "gmail_send", "drive_read")
  
  // State tracking
  status: text("status").default("pending").notNull(), // "pending" | "success" | "failure"
  
  // Request/Response data
  request: text("request", { mode: "json" }).notNull(), // Tool call parameters
  response: text("response", { mode: "json" }), // Tool execution result (set when completed)
  errorMessage: text("error_message"), // Error details if failed
  
  // Timing
  startedAt: integer("started_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  duration: integer("duration"), // Duration in milliseconds
  
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_tool_call_logs_chat").on(table.chatId),
  index("idx_tool_call_logs_message").on(table.messageId),
  index("idx_tool_call_logs_status").on(table.status),
]);

export const insertToolCallLogSchema = createInsertSchema(toolCallLogs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  completedAt: true,
});
export type InsertToolCallLog = z.infer<typeof insertToolCallLogSchema>;
export type ToolCallLog = typeof toolCallLogs.$inferSelect;

// =============================================================================
// EXECUTION LOGS SYSTEM
// =============================================================================
/**
 * EXECUTION LOGS TABLE
 * --------------------
 * Audit trail for all tool executions, especially important for
 * security-sensitive operations like autoexec scripts.
 */
export const executionLogs = sqliteTable("execution_logs", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  taskId: text("task_id").references(() => toolTasks.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  input: text("input", { mode: "json" }), // Input parameters as JSONB
  output: text("output", { mode: "json" }), // Output/result as JSONB
  exitCode: text("exit_code"),
  duration: text("duration"), // Execution time in milliseconds
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertExecutionLogSchema = createInsertSchema(executionLogs).omit({
  id: true,
  createdAt: true,
});
export type InsertExecutionLog = z.infer<typeof insertExecutionLogSchema>;
export type ExecutionLog = typeof executionLogs.$inferSelect;
// TASK QUEUE SYSTEM - AI batch processing queue
// =============================================================================
/**
 * QUEUED TASKS TABLE
 * ------------------
 * Stores tasks that the AI has prepared for batch execution.
 * 
 * When a user requests complex work (like "research topic X"), the AI
 * generates a list of subtasks that get queued here for processing.
 * 
 * Task lifecycle: pending -> running -> completed/failed/cancelled
 * 
 * Tasks can have parent-child relationships for hierarchical execution.
 */
export const queuedTasks = sqliteTable("queued_tasks", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Optional parent task for hierarchical task trees
  parentId: text("parent_id").references((): any => queuedTasks.id, { onDelete: "cascade" }),
  
  // Link to chat where task was created
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  
  // Task details
  title: text("title").notNull(),
  description: text("description"),
  taskType: text("task_type").notNull(), // research, action, analysis, synthesis, etc.
  
  // Priority for queue ordering (higher = more urgent)
  priority: integer("priority").default(0).notNull(),
  
  // Execution status
  status: text("status").default("pending").notNull(), // pending, running, completed, failed, cancelled
  
  // Input/output data
  input: text("input", { mode: "json" }), // Task parameters and context
  output: text("output", { mode: "json" }), // Result after execution
  error: text("error"), // Error message if failed
  
  // Execution mode and flow control
  executionMode: text("execution_mode").default("sequential").notNull(), // sequential, parallel
  condition: text("condition"), // Natural language condition for if/then logic
  conditionResult: integer("condition_result", { mode: "boolean" }), // Result of condition evaluation
  dependencies: text("dependencies", { mode: "json" }).$type<string[]>(), // Array of task IDs that must complete first
  
  // Operator interaction
  waitingForInput: integer("waiting_for_input", { mode: "boolean" }).default(false).notNull(),
  inputPrompt: text("input_prompt"), // What to ask the operator
  operatorInput: text("operator_input"), // Response from operator
  
  // Workflow reference
  workflowId: text("workflow_id"), // Links to a workflow definition
  
  // Metadata
  estimatedDuration: integer("estimated_duration"), // Estimated seconds to complete
  actualDuration: integer("actual_duration"), // Actual seconds taken
  retryCount: integer("retry_count").default(0),
  maxRetries: integer("max_retries").default(3),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

export const insertQueuedTaskSchema = createInsertSchema(queuedTasks).omit({
  id: true,
  createdAt: true,
  startedAt: true,
  completedAt: true,
});
export type InsertQueuedTask = z.infer<typeof insertQueuedTaskSchema>;
export type QueuedTask = typeof queuedTasks.$inferSelect;




// ============================================================================
// SCHEDULES - Cron jobs and scheduled task execution
// ============================================================================

export const schedules = sqliteTable("schedules", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Schedule identity
  name: text("name").notNull(),
  description: text("description"),
  
  // Cron expression (e.g., "0 9 * * 1" = every Monday at 9am)
  cronExpression: text("cron_expression").notNull(),
  timezone: text("timezone").default("UTC").notNull(),
  
  // What to execute
  taskTemplate: text("task_template", { mode: "json" }).notNull(), // Task definition to create when triggered
  workflowId: text("workflow_id"), // Or link to a workflow
  
  // State
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
  nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }),
  runCount: integer("run_count").default(0).notNull(),
  
  // Error handling
  lastError: text("last_error"),
  consecutiveFailures: integer("consecutive_failures").default(0),
  maxConsecutiveFailures: integer("max_consecutive_failures").default(3),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertScheduleSchema = createInsertSchema(schedules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastRunAt: true,
  nextRunAt: true,
  runCount: true,
  consecutiveFailures: true,
  lastError: true,
});
export type InsertSchedule = z.infer<typeof insertScheduleSchema>;
export type Schedule = typeof schedules.$inferSelect;

// ============================================================================
// TRIGGERS - Event-driven task execution
// ============================================================================

export const triggers = sqliteTable("triggers", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Trigger identity
  name: text("name").notNull(),
  description: text("description"),
  
  // Trigger type and configuration
  triggerType: text("trigger_type").notNull(), // email, sms, prompt_keyword, webhook, manual
  
  // Pattern matching (depends on trigger type)
  pattern: text("pattern"), // Regex or keyword pattern
  senderFilter: text("sender_filter"), // For email/SMS: filter by sender
  subjectFilter: text("subject_filter"), // For email: filter by subject
  
  // What to execute
  taskTemplate: text("task_template", { mode: "json" }), // Task definition to create when triggered
  workflowId: text("workflow_id"), // Or link to a workflow
  priority: integer("priority").default(5).notNull(), // Priority for triggered tasks
  
  // Webhook-specific
  webhookSecret: text("webhook_secret"), // For validating webhook calls
  
  // State
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  lastTriggeredAt: integer("last_triggered_at", { mode: "timestamp_ms" }),
  triggerCount: integer("trigger_count").default(0).notNull(),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertTriggerSchema = createInsertSchema(triggers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastTriggeredAt: true,
  triggerCount: true,
});
export type InsertTrigger = z.infer<typeof insertTriggerSchema>;
export type Trigger = typeof triggers.$inferSelect;


// ============================================================================
// WORKFLOWS - Reusable workflow definitions
// ============================================================================

export const workflows = sqliteTable("workflows", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Workflow identity
  name: text("name").notNull(),
  description: text("description"),
  
  // Workflow definition
  steps: text("steps", { mode: "json" }).notNull(), // Array of step definitions
  
  // Execution settings
  defaultExecutionMode: text("default_execution_mode").default("sequential").notNull(),
  maxParallelTasks: integer("max_parallel_tasks").default(3),
  timeoutSeconds: integer("timeout_seconds").default(3600), // 1 hour default
  
  // State
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  version: integer("version").default(1).notNull(),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertWorkflowSchema = createInsertSchema(workflows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  version: true,
});
export type InsertWorkflow = z.infer<typeof insertWorkflowSchema>;
export type Workflow = typeof workflows.$inferSelect;

// ============================================================================
// EXECUTOR STATE - Track executor status
// ============================================================================

export const executorState = sqliteTable("executor_state", {
  id: text("id").primaryKey().default("singleton"), // Only one row
  
  // Executor status
  status: text("status").default("stopped").notNull(), // running, stopped, paused
  
  // Current execution
  currentTaskId: text("current_task_id"),
  runningTaskIds: text("running_task_ids", { mode: "json" }).$type<string[]>(), // For parallel execution
  
  // Statistics
  tasksProcessed: integer("tasks_processed").default(0).notNull(),
  tasksFailed: integer("tasks_failed").default(0).notNull(),
  lastActivityAt: integer("last_activity_at", { mode: "timestamp_ms" }),
  
  // Settings
  maxParallelTasks: integer("max_parallel_tasks").default(3),
  pollIntervalMs: integer("poll_interval_ms").default(5000),
  
  // Timestamps
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export type ExecutorState = typeof executorState.$inferSelect;

// ============================================================================
// COLLABORATIVE EDITING - Real-time collaborative sessions
// ============================================================================

/**
 * COLLABORATIVE SESSIONS TABLE
 * ----------------------------
 * Stores active collaborative editing sessions where multiple participants
 * (users and AI) can edit files together in real-time.
 */
export const collaborativeSessions = sqliteTable("collaborative_sessions", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Session identity
  name: text("name").notNull(),
  description: text("description"),
  
  // Owner/host of the session
  hostUserId: text("host_user_id").references(() => users.id),
  
  // Files being edited in this session
  files: text("files", { mode: "json" }).notNull().default([]), // Array of {path, content, language}
  
  // Session settings
  isVoiceEnabled: integer("is_voice_enabled", { mode: "boolean" }).default(true).notNull(),
  isPublic: integer("is_public", { mode: "boolean" }).default(false).notNull(),
  maxParticipants: integer("max_participants").default(5),
  
  // State
  status: text("status").default("active").notNull(), // active, paused, ended
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
});

export const insertCollaborativeSessionSchema = createInsertSchema(collaborativeSessions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  endedAt: true,
});
export type InsertCollaborativeSession = z.infer<typeof insertCollaborativeSessionSchema>;
export type CollaborativeSession = typeof collaborativeSessions.$inferSelect;

/**
 * SESSION PARTICIPANTS TABLE
 * --------------------------
 * Tracks who is currently participating in a collaborative session.
 */
export const sessionParticipants = sqliteTable("session_participants", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // References
  sessionId: text("session_id").references(() => collaborativeSessions.id, { onDelete: "cascade" }).notNull(),
  userId: text("user_id").references(() => users.id),
  
  // Participant identity (for AI or anonymous users)
  participantType: text("participant_type").default("user").notNull(), // user, ai, guest
  displayName: text("display_name").notNull(),
  avatarColor: text("avatar_color").default("#4285f4"),
  
  // Permissions
  canEdit: integer("can_edit", { mode: "boolean" }).default(true).notNull(),
  canVoice: integer("can_voice", { mode: "boolean" }).default(true).notNull(),
  
  // Current state
  isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  
  // Timestamps
  joinedAt: integer("joined_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  leftAt: integer("left_at", { mode: "timestamp_ms" }),
});

export const insertSessionParticipantSchema = createInsertSchema(sessionParticipants).omit({
  id: true,
  joinedAt: true,
  leftAt: true,
});
export type InsertSessionParticipant = z.infer<typeof insertSessionParticipantSchema>;
export type SessionParticipant = typeof sessionParticipants.$inferSelect;

/**
 * CURSOR POSITIONS TABLE
 * ----------------------
 * Stores real-time cursor positions for each participant in a session.
 * Updated frequently via WebSocket, periodically persisted.
 */
export const cursorPositions = sqliteTable("cursor_positions", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // References
  sessionId: text("session_id").references(() => collaborativeSessions.id, { onDelete: "cascade" }).notNull(),
  participantId: text("participant_id").references(() => sessionParticipants.id, { onDelete: "cascade" }).notNull(),
  
  // File context
  filePath: text("file_path").notNull(),
  
  // Cursor position
  line: integer("line").notNull(),
  column: integer("column").notNull(),
  
  // Selection (if any)
  selectionStartLine: integer("selection_start_line"),
  selectionStartColumn: integer("selection_start_column"),
  selectionEndLine: integer("selection_end_line"),
  selectionEndColumn: integer("selection_end_column"),
  
  // Timestamps
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export type CursorPosition = typeof cursorPositions.$inferSelect;

/**
 * EDIT OPERATIONS TABLE
 * ---------------------
 * Stores edit operations for conflict resolution (OT/CRDT).
 * Each operation represents a change to the document.
 */
export const editOperations = sqliteTable("edit_operations", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // References
  sessionId: text("session_id").references(() => collaborativeSessions.id, { onDelete: "cascade" }).notNull(),
  participantId: text("participant_id").references(() => sessionParticipants.id).notNull(),
  
  // File context
  filePath: text("file_path").notNull(),
  
  // Operation details
  operationType: text("operation_type").notNull(), // insert, delete, replace
  position: integer("position").notNull(), // Character position in document
  length: integer("length"), // For delete/replace: number of chars affected
  text: text("text"), // For insert/replace: the text to insert
  
  // Versioning for OT
  baseVersion: integer("base_version").notNull(),
  resultVersion: integer("result_version").notNull(),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_edit_ops_session").on(table.sessionId),
  index("idx_edit_ops_version").on(table.sessionId, table.baseVersion),
]);

export type EditOperation = typeof editOperations.$inferSelect;

// =============================================================================
// JOB ORCHESTRATION TABLES
// For multi-worker agent job processing with DAG dependencies
// =============================================================================

/**
 * AGENT JOBS TABLE
 * -----------------
 * Tracks jobs submitted to the orchestration system.
 * Supports DAG-based dependencies, priority queues, and parallel execution.
 */
export const agentJobs = sqliteTable("agent_jobs", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Job identification
  name: text("name").notNull(),
  type: text("type").notNull(), // 'prompt', 'tool', 'composite', 'workflow'
  
  // Priority (0 = highest, 10 = lowest)
  priority: integer("priority").default(5).notNull(),
  
  // Parent job (for hierarchical/composite jobs)
  parentJobId: text("parent_job_id").references((): any => agentJobs.id, { onDelete: "cascade" }),
  
  // Dependencies (array of job IDs that must complete before this job runs)
  dependencies: text("dependencies", { mode: "json" }).$type<string[]>().default([]),
  
  // Execution mode
  executionMode: text("execution_mode").default("sequential").notNull(), // 'sequential', 'parallel', 'batch'
  
  // Job payload (prompt, tool args, etc.)
  payload: text("payload", { mode: "json" }).notNull(),
  
  // Status tracking
  status: text("status").default("pending").notNull(), // 'pending', 'queued', 'running', 'completed', 'failed', 'cancelled'
  
  // Assignment
  workerId: text("worker_id"),
  
  // Retry configuration
  maxRetries: integer("max_retries").default(3),
  retryCount: integer("retry_count").default(0),
  
  // Timeout (milliseconds)
  timeout: integer("timeout").default(300000), // 5 minutes default
  
  // Scheduling
  scheduledFor: integer("scheduled_for", { mode: "timestamp_ms" }),
  cronExpression: text("cron_expression"),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  
  // User association
  userId: text("user_id"),
}, (table) => [
  index("idx_agent_jobs_status").on(table.status),
  index("idx_agent_jobs_priority").on(table.priority),
  index("idx_agent_jobs_parent").on(table.parentJobId),
  index("idx_agent_jobs_scheduled").on(table.scheduledFor),
]);

export const insertAgentJobSchema = createInsertSchema(agentJobs).omit({
  id: true,
  createdAt: true,
  startedAt: true,
  completedAt: true,
});
export type InsertAgentJob = z.infer<typeof insertAgentJobSchema>;
export type AgentJob = typeof agentJobs.$inferSelect;

/**
 * JOB RESULTS TABLE
 * ------------------
 * Stores outputs from completed jobs.
 * Supports structured results, streaming data, and aggregation.
 */
export const jobResults = sqliteTable("job_results", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Job reference
  jobId: text("job_id").references(() => agentJobs.id, { onDelete: "cascade" }).notNull().unique(),
  
  // Result data
  success: integer("success", { mode: "boolean" }).notNull(),
  output: text("output", { mode: "json" }), // Structured result data
  error: text("error"), // Error message if failed
  
  // Token usage tracking
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  
  // Execution metrics
  durationMs: integer("duration_ms"),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_job_results_job").on(table.jobId),
]);

export const insertJobResultSchema = createInsertSchema(jobResults).omit({
  id: true,
  createdAt: true,
});
export type InsertJobResult = z.infer<typeof insertJobResultSchema>;
export type JobResult = typeof jobResults.$inferSelect;

/**
 * AGENT WORKERS TABLE
 * --------------------
 * Tracks active workers in the pool.
 * Used for health checks, load balancing, and auto-restart.
 */
export const agentWorkers = sqliteTable("agent_workers", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Worker identification
  name: text("name").notNull(),
  type: text("type").default("gemini").notNull(), // 'gemini', 'custom'
  
  // Status
  status: text("status").default("idle").notNull(), // 'idle', 'busy', 'offline', 'error'
  
  // Current job
  currentJobId: text("current_job_id").references(() => agentJobs.id),
  
  // Capacity
  maxConcurrency: integer("max_concurrency").default(1),
  activeJobs: integer("active_jobs").default(0),
  
  // Health tracking
  lastHeartbeat: integer("last_heartbeat", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  consecutiveFailures: integer("consecutive_failures").default(0),
  
  // Metrics
  totalJobsProcessed: integer("total_jobs_processed").default(0),
  totalTokensUsed: integer("total_tokens_used").default(0),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_agent_workers_status").on(table.status),
  index("idx_agent_workers_heartbeat").on(table.lastHeartbeat),
]);

export const insertAgentWorkerSchema = createInsertSchema(agentWorkers).omit({
  id: true,
  createdAt: true,
  lastHeartbeat: true,
});
export type InsertAgentWorker = z.infer<typeof insertAgentWorkerSchema>;
export type AgentWorker = typeof agentWorkers.$inferSelect;

// =============================================================================
// AGENT IDENTITY SYSTEM
// For per-agent attribution of GitHub/Google Workspace actions
// =============================================================================

/**
 * AGENT IDENTITIES TABLE
 * ----------------------
 * Stores distinct agent identities for attribution of automated actions.
 * Each agent has its own identity that can be used to sign commits, PRs,
 * issues, and other automated operations.
 * 
 * While actions are authenticated using the primary user's API key,
 * the author/creator is attributed to the specific agent.
 */
export const agentIdentities = sqliteTable("agent_identities", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Agent identification
  name: text("name").notNull().unique(), // e.g., "Agentia Compiler"
  email: text("email").notNull(), // Git commit email, e.g., "compiler@agentia.dev"
  username: text("username"), // Optional GitHub username if dedicated account exists
  
  // Agent type and permissions
  agentType: text("agent_type").notNull(), // 'compiler', 'guest', 'specialized'
  permissionLevel: text("permission_level").default("full").notNull(), // 'full', 'limited', 'readonly'
  
  // Display information
  displayName: text("display_name").notNull(), // Human-readable name
  avatarUrl: text("avatar_url"), // Optional avatar image URL
  description: text("description"), // Agent's purpose/role
  
  // Configuration
  githubSignature: text("github_signature"), // Signature added to commits/PRs
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
});

export const insertAgentIdentitySchema = createInsertSchema(agentIdentities).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAgentIdentity = z.infer<typeof insertAgentIdentitySchema>;
export type AgentIdentity = typeof agentIdentities.$inferSelect;

/**
 * AGENT ACTIVITY LOG TABLE
 * -------------------------
 * Audit trail of all actions performed by agents.
 * Tracks GitHub commits, PRs, issues, and Google Workspace operations.
 */
export const agentActivityLog = sqliteTable("agent_activity_log", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // Agent reference
  agentId: text("agent_id").references(() => agentIdentities.id, { onDelete: "cascade" }).notNull(),
  
  // Activity details
  activityType: text("activity_type").notNull(), // 'commit', 'pr', 'issue', 'email', 'doc_edit', etc.
  platform: text("platform").notNull(), // 'github', 'gmail', 'drive', 'calendar', etc.
  
  // Resource identification
  resourceType: text("resource_type"), // 'repository', 'issue', 'pull_request', 'email', 'document'
  resourceId: text("resource_id"), // External ID (PR number, commit SHA, email ID, etc.)
  resourceUrl: text("resource_url"), // Direct link to the resource
  
  // Action details
  action: text("action").notNull(), // 'create', 'update', 'delete', 'comment'
  title: text("title"), // Brief description of the action
  metadata: text("metadata", { mode: "json" }), // Additional context (commit message, PR body, etc.)
  
  // Result
  success: integer("success", { mode: "boolean" }).default(true).notNull(),
  errorMessage: text("error_message"),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
}, (table) => [
  index("idx_agent_activity_agent").on(table.agentId),
  index("idx_agent_activity_type").on(table.activityType),
  index("idx_agent_activity_platform").on(table.platform),
]);

export const insertAgentActivityLogSchema = createInsertSchema(agentActivityLog).omit({
  id: true,
  createdAt: true,
});
export type InsertAgentActivityLog = z.infer<typeof insertAgentActivityLogSchema>;
export type AgentActivityLog = typeof agentActivityLog.$inferSelect;



// =============================================================================
// TO-DO LIST SYSTEM
// =============================================================================

/**
 * TODO_ITEMS TABLE
 * ----------------
 * Stores persistent to-do list items for users.
 * This master to-do list is included in every prompt to inform the AI's
 * decision-making and help it prioritize tasks.
 * 
 * The to-do list is:
 * - Stored in the database for persistence across resets
 * - Cached to logs/todo.md for introspection
 * - Included in every system prompt as a header message
 * 
 * PRIORITY SYSTEM:
 * - Higher numbers = higher priority
 * - Used for sorting and AI decision-making
 * 
 * STATUS VALUES:
 * - "pending": Not started
 * - "in_progress": Currently being worked on
 * - "completed": Finished
 * - "blocked": Waiting on something
 * - "cancelled": No longer relevant
 */
export const todoItems = sqliteTable("todo_items", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  
  // User association
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  
  // Content
  title: text("title").notNull(),
  description: text("description"),
  
  // Status tracking
  status: text("status").default("pending").notNull(), // pending, in_progress, completed, blocked, cancelled
  
  // Priority (higher = more important)
  priority: integer("priority").default(0).notNull(),
  
  // Context & metadata
  category: text("category"), // e.g., "bug", "feature", "research", "maintenance"
  tags: text("tags", { mode: "json" }).$type<string[]>(), // Flexible categorization
  relatedChatId: text("related_chat_id").references(() => chats.id, { onDelete: "set null" }),
  
  // Timestamps
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull(),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
}, (table) => [
  index("idx_todo_items_user").on(table.userId),
  index("idx_todo_items_status").on(table.status),
  index("idx_todo_items_priority").on(table.priority),
]);

export const insertTodoItemSchema = createInsertSchema(todoItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  completedAt: true,
});
export type InsertTodoItem = z.infer<typeof insertTodoItemSchema>;
export type TodoItem = typeof todoItems.$inferSelect;
