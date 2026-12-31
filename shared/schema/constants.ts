export const GUEST_USER_ID = "guest";
export const DEFAULT_AGENT_NAME = "Meowstik";
export const DEFAULT_DISPLAY_NAME = "Meowstik AI";
export const DEFAULT_BRAND_COLOR = "#3B82F6";
/**
 * All available tool types for the LLM to use
 */
export const ToolTypes = {
  // ==========================================================================
  // V2 CORE PRIMITIVES (7 foundational tools)
  // ==========================================================================
  TERMINAL: "terminal",       // Non-interactive shell command
  GET: "get",                 // Read file or URL
  PUT: "put",                 // Write file
  WRITE: "write",             // Output to chat window
  LOG: "log",                 // Append to log file
  SAY: "say",                 // HD voice output
  // SSH: "ssh",              // Persistent 2-way connection
  
  // ==========================================================================
  // LEGACY NAMES (maintained for backward compatibility)
  // ==========================================================================
  // Core operations
  API_CALL: "api_call",
 
  FILE_UPLOAD: "file_upload",
  SEARCH: "search",
  WEB_SEARCH: "web_search",
  GOOGLE_SEARCH: "google_search",
  DUCKDUCKGO_SEARCH: "duckduckgo_search",
  BROWSER_SCRAPE: "browser_scrape",
  CUSTOM: "custom",
  
  // Gmail operations
  GMAIL_LIST: "gmail_list",
  GMAIL_READ: "gmail_read",
  GMAIL_SEND: "gmail_send",
  GMAIL_SEARCH: "gmail_search",
  
  // Google Drive operations
  DRIVE_LIST: "drive_list",
  DRIVE_READ: "drive_read",
  DRIVE_CREATE: "drive_create",
  DRIVE_UPDATE: "drive_update",
  DRIVE_DELETE: "drive_delete",
  DRIVE_SEARCH: "drive_search",
  
  // Google Calendar operations
  CALENDAR_LIST: "calendar_list",
  CALENDAR_EVENTS: "calendar_events",
  CALENDAR_CREATE: "calendar_create",
  CALENDAR_UPDATE: "calendar_update",
  CALENDAR_DELETE: "calendar_delete",
  
  // Google Docs operations
  DOCS_READ: "docs_read",
  DOCS_CREATE: "docs_create",
  DOCS_APPEND: "docs_append",
  DOCS_REPLACE: "docs_replace",
  
  // Google Sheets operations
  SHEETS_READ: "sheets_read",
  SHEETS_WRITE: "sheets_write",
  SHEETS_APPEND: "sheets_append",
  SHEETS_CREATE: "sheets_create",
  SHEETS_CLEAR: "sheets_clear",
  
  // Google Tasks operations
  TASKS_LIST: "tasks_list",
  TASKS_GET: "tasks_get",
  TASKS_CREATE: "tasks_create",
  TASKS_UPDATE: "tasks_update",
  TASKS_COMPLETE: "tasks_complete",
  TASKS_DELETE: "tasks_delete",
  
  // Terminal operations
  TERMINAL_EXECUTE: "terminal_execute",
  
  // Tavily deep research
  TAVILY_SEARCH: "tavily_search",
  TAVILY_QNA: "tavily_qna",
  TAVILY_RESEARCH: "tavily_research",
  
  // Perplexity AI search
  PERPLEXITY_SEARCH: "perplexity_search",
  PERPLEXITY_QUICK: "perplexity_quick",
  PERPLEXITY_RESEARCH: "perplexity_research",
  PERPLEXITY_NEWS: "perplexity_news",
  
  // Browserbase operations (REMOVED)
  // BROWSERBASE_LOAD: "browserbase_load",
  // BROWSERBASE_SCREENSHOT: "browserbase_screenshot",
  // BROWSERBASE_ACTION: "browserbase_action",
  
  // GitHub operations
  GITHUB_REPOS: "github_repos",
  GITHUB_REPO_GET: "github_repo_get",
  GITHUB_REPO_SEARCH: "github_repo_search",
  GITHUB_CONTENTS: "github_contents",
  GITHUB_FILE_READ: "github_file_read",
  GITHUB_CODE_SEARCH: "github_code_search",
  GITHUB_ISSUES: "github_issues",
  GITHUB_ISSUE_GET: "github_issue_get",
  GITHUB_ISSUE_CREATE: "github_issue_create",
  GITHUB_ISSUE_UPDATE: "github_issue_update",
  GITHUB_ISSUE_COMMENT: "github_issue_comment",
  GITHUB_PULLS: "github_pulls",
  GITHUB_PULL_GET: "github_pull_get",
  GITHUB_COMMITS: "github_commits",
  GITHUB_USER: "github_user",
  
  // Queue operations (AI batch processing)
  QUEUE_CREATE: "queue_create",
  QUEUE_BATCH: "queue_batch",
  QUEUE_LIST: "queue_list",
  QUEUE_START: "queue_start",
  
  // Debug operations
  DEBUG_ECHO: "debug_echo",
  
  // Chat output - primary tool for sending content to chat window (non-terminating)
  SEND_CHAT: "write",
  
  // Turn control - terminates the interactive agentic loop (ONLY way to end turn)
  END_TURN: "end_turn",
  
  // File operations
  FILE_GET: "get",
  FILE_PUT: "put",
  // Legacy aliases kept for dispatcher switch compatibility
  FILE_GET_ALIAS: "file_get",
  FILE_PUT_ALIAS: "file_put",

  // Database tools
  DB_TABLES: "db_tables",
  DB_QUERY: "db_query",
  DB_INSERT: "db_insert",
  DB_DELETE: "db_delete",
  
  // Twilio SMS/Voice operations
  SMS_SEND: "sms_send",
  SMS_LIST: "sms_list",
  CALL_MAKE: "call_make",
  CALL_LIST: "call_list",
  
  // Arduino/Hardware IoT
  ARDUINO_LIST_BOARDS: "arduino_list_boards",
  ARDUINO_COMPILE: "arduino_compile",
  ARDUINO_UPLOAD: "arduino_upload",
  ARDUINO_CREATE_SKETCH: "arduino_create_sketch",
  ARDUINO_INSTALL_LIBRARY: "arduino_install_library",
  ARDUINO_SEARCH_LIBRARIES: "arduino_search_libraries",
  
  // Google Contacts operations
  CONTACTS_LIST: "contacts_list",
  CONTACTS_SEARCH: "contacts_search",
  CONTACTS_GET: "contacts_get",
  CONTACTS_CREATE: "contacts_create",
  CONTACTS_UPDATE: "contacts_update",
  CONTACTS_DELETE: "contacts_delete",
  IONOS_DOMAIN_AVAILABILITY: "ionos_domain_availability",
  IONOS_DOMAIN_RECOMMENDATIONS: "ionos_domain_recommendations",
  IONOS_DNS_LIST_ZONES: "ionos_dns_list_zones",
  IONOS_DNS_GET_ZONE: "ionos_dns_get_zone",
  IONOS_DNS_CREATE_RECORDS: "ionos_dns_create_records",
  IONOS_DNS_UPDATE_RECORD: "ionos_dns_update_record",
  IONOS_DNS_DELETE_RECORD: "ionos_dns_delete_record",
} as const;

export type ToolType = typeof ToolTypes[keyof typeof ToolTypes];
/**
 * Available voice options for expressive speech synthesis
 * Each voice has unique characteristics suitable for different use cases
 */
export const SayVoiceIds = [
  "Kore",    // Default female voice - warm and professional
  "Puck",    // Energetic and playful
  "Charon",  // Deep and authoritative
  "Fenrir",  // Bold and dramatic
  "Aoede",   // Melodic and soothing
  "Leda",    // Clear and articulate
  "Orus",    // Calm and measured
  "Zephyr",  // Light and airy
] as const;
export type SayVoiceId = typeof SayVoiceIds[number];
/**
 * Speaking style options that affect how the text is delivered
 * These modify the emotional tone and delivery of the speech
 */
export const SayStyles = [
  "natural",              // Default conversational tone
  "Say cheerfully",       // Upbeat and positive
  "Say seriously",        // Formal and grave
  "Say excitedly",        // High energy and enthusiastic
  "Say calmly",           // Relaxed and soothing
  "Say dramatically",     // Theatrical with emphasis
  "Whisper",              // Soft and quiet
  "Say like a news anchor", // Professional broadcast style
  "Say warmly",           // Friendly and inviting
  "Say professionally",   // Business-appropriate tone
] as const;
export type SayStyle = typeof SayStyles[number];
/**
 * Message role enum for type safety
 */
export const MessageRole = {
  USER: "user",
  AI: "ai",
} as const;
export type MessageRoleType = typeof MessageRole[keyof typeof MessageRole];
/**
 * Task type constants
 */
export const TaskTypes = {
  RESEARCH: "research",      // Deep dive into a topic
  ACTION: "action",          // Execute a specific action
  ANALYSIS: "analysis",      // Analyze data or content
  SYNTHESIS: "synthesis",    // Combine information into output
  FETCH: "fetch",           // Retrieve data from a source
  TRANSFORM: "transform",    // Convert data format
  VALIDATE: "validate",      // Verify or check something
  NOTIFY: "notify",          // Send notification or message
} as const;

export type TaskType = typeof TaskTypes[keyof typeof TaskTypes];
/**
 * Task status constants
 */
export const TaskStatuses = {
  PENDING: "pending",
  RUNNING: "running",
  PAUSED: "paused",
  WAITING_INPUT: "waiting_input",
  WAITING_DEPENDENCY: "waiting_dependency",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
} as const;

export type TaskStatus = typeof TaskStatuses[keyof typeof TaskStatuses];
/**
 * Execution mode constants
 */
export const ExecutionModes = {
  SEQUENTIAL: "sequential",
  PARALLEL: "parallel",
} as const;

export type ExecutionMode = typeof ExecutionModes[keyof typeof ExecutionModes];
/**
 * Trigger type constants
 */
export const TriggerTypes = {
  EMAIL: "email",           // Triggered by incoming email
  SMS: "sms",               // Triggered by incoming SMS (Twilio)
  PROMPT_KEYWORD: "prompt_keyword", // Triggered by keyword in user prompt
  WEBHOOK: "webhook",       // Triggered by external HTTP request
  MANUAL: "manual",         // Triggered manually by user
} as const;

export type TriggerType = typeof TriggerTypes[keyof typeof TriggerTypes];
/**
 * Agent type constants
 */
export const AgentTypes = {
  COMPILER: "compiler",     // Main AI agent with full permissions
  GUEST: "guest",           // Guest user agent with limited permissions
  SPECIALIZED: "specialized" // Specialized agents for specific tasks
} as const;

export type AgentType = typeof AgentTypes[keyof typeof AgentTypes];
/**
 * Permission level constants
 */
export const PermissionLevels = {
  FULL: "full",       // Full access to all operations
  LIMITED: "limited", // Limited access (read + basic write)
  READONLY: "readonly" // Read-only access
} as const;

export type PermissionLevel = typeof PermissionLevels[keyof typeof PermissionLevels];
