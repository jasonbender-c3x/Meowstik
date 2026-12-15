# Summarization Engine

The summarization module provides callable Gemini utilities for conversation and
feedback text. These functions are not currently invoked automatically by the
chat or feedback routes, and their output does not drive an automatic
self-improvement workflow.

**Location:** `server/services/summarization-engine.ts`

---

## Purpose

Conversation summaries can be persisted for later use. Feedback batch summaries
are returned to the caller but are not persisted by this module.

```mermaid
graph LR
    Convos[Raw Conversations\nin DB] -->|summarizeConversation| SE
    Feedback[Feedback records] -->|summarizeFeedbackBatch\nwhen explicitly called| SE
    SE[Summarization utilities\nGemini 2.0 Flash] --> DB[(conversation_summaries\ntable)]
    SE --> Result[Feedback summary result\nreturned to caller]
```

---

## API

```typescript
import {
  summarizeConversation,
  summarizeFeedbackBatch,
  getOrCreateSummary
} from "./services/summarization-engine";
```

### `summarizeConversation(chatId: string): Promise<ConversationSummary>`

Fetches all messages in a chat (up to 100), sends them to Gemini 2.0 Flash, and returns a structured summary. **Persists the result to the database.**

```typescript
const summary = await summarizeConversation("chat_abc123");
// {
//   chatId: "chat_abc123",
//   summary: "User asked for help debugging a Node.js memory leak...",
//   keyTopics: ["memory leak", "Node.js", "heap profiling"],
//   sentiment: "positive",
//   createdAt: Date
// }
```

### `summarizeFeedbackBatch(feedbackItems: Feedback[]): Promise<FeedbackSummary>`

Analyzes up to 50 feedback entries and returns high-level patterns. The current
repository has no caller that runs this as part of the feedback or chat flow.

```typescript
const fbSummary = await summarizeFeedbackBatch(feedbackItems);
// {
//   patterns: ["Users frequently ask follow-up clarifications"],
//   commonIssues: ["Responses too long for simple questions"],
//   improvementAreas: ["Shorter default response length", "Better code formatting"],
//   createdAt: Date
// }
```

### `getOrCreateSummary(chatId: string): Promise<ConversationSummary>`

Cached version of `summarizeConversation`. Checks the database first — if a summary already exists for this `chatId`, returns it without calling the LLM. Otherwise generates and stores a new one.

```typescript
// Fast — returns cached summary if available
const summary = await getOrCreateSummary("chat_abc123");
```

---

## Types

```typescript
interface ConversationSummary {
  chatId: string;
  summary: string;           // 2-3 sentence narrative summary
  keyTopics: string[];       // ["topic1", "topic2", ...]
  sentiment: "positive" | "neutral" | "negative";
  createdAt: Date;
}

interface FeedbackSummary {
  patterns: string[];         // Observed behavioral patterns
  commonIssues: string[];     // Frequently reported problems
  improvementAreas: string[]; // Suggested focus areas for improvement
  createdAt: Date;
}
```

---

## Database — `conversation_summaries` Table

| Column | Type | Description |
|--------|------|-------------|
| `id` | `text` (PK) | nanoid auto-generated |
| `chatId` | `text` (FK → `chats.id`) | Source conversation, cascades on delete |
| `summary` | `text` | 2-3 sentence narrative |
| `keyTopics` | `text` (JSON `string[]`) | Extracted topic tags |
| `sentiment` | `text` | `positive` \| `neutral` \| `negative` |
| `modelUsed` | `text` | Model that generated the summary |
| `createdAt` | `integer` (timestamp ms) | Generation timestamp |

**Storage methods** (in `server/storage.ts`):
```typescript
storage.createConversationSummary(data: InsertConversationSummary)
storage.getConversationSummary(chatId: string)   // most recent for chat
storage.getRecentSummaries(limit: number)
```

---

## Model

Uses **`gemini-2.0-flash`** — chosen because:
- Very cheap per token
- Fast response time
- Sufficient quality for summarization tasks
- Uses the model specified by the module's `MODEL` constant

The model constant is defined at the top of `summarization-engine.ts`:
```typescript
const MODEL = "gemini-2.0-flash";
```

---

## Current integration status

The functions are exported for explicit callers, but there are no current
imports of this module outside itself. `summarizeConversation` persists records
to `conversation_summaries`; `summarizeFeedbackBatch` only returns a
`FeedbackSummary`. Neither function is automatically triggered by chat,
feedback submission, or a GitHub PR workflow. See
[Architecture](./ARCHITECTURE.md#feedback-and-summarization) for the surrounding
implemented data flow.

---

## Future Uses

- **Conversation history compression** — summarize old messages to stay within context window limits
- **User preference learning** — extract communication preferences from summaries
- **Cross-conversation patterns** — identify topics the user returns to repeatedly
