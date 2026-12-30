# Master To-Do List Implementation

## Overview

This document describes Meowstik's persistent task manager. Tasks are stored in SQLite and included in the current user's AI prompt; the database is the single source of truth.

## Integration Strategy

Meowstik's task manager uses the existing `todo_items` table and `/api/todos` API, avoiding a second source of truth or a required third-party account. The `/todos` page provides the user-facing interface. Google Tasks remains a separate integration for tasks managed in a Google account, while `/api/queue` continues to manage executable agent jobs. Markdown files are not used for task storage or synchronization.

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    User/API Client                      │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│              RESTful API Endpoints                      │
│              /api/todos/*                               │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│              Storage Layer (Repository)                 │
│              server/storage.ts                          │
└───────────┬─────────────────────────────┬───────────────┘
            │                             │
            ▼                             ▼
┌───────────────────────┐
│      SQLite DB        │
│    todo_items table   │
└───────────┬───────────┘
            │
            ▼
┌──────────────────────────┐
│  Prompt Composer         │
│  Loads & formats for AI  │
└──────────────────────────┘
```

## Database Schema

### `todo_items` Table

| Column | Type | Description |
|--------|------|-------------|
| `id` | varchar (UUID) | Primary key |
| `user_id` | varchar | Foreign key to users table |
| `title` | text | The to-do item title (required) |
| `description` | text | Optional detailed description |
| `status` | text | pending, in_progress, completed, blocked, cancelled |
| `priority` | integer | Higher = more important (default: 0) |
| `category` | text | Optional category (e.g., bug, feature, research) |
| `tags` | text[] | Array of tags for flexible categorization |
| `related_chat_id` | varchar | Optional link to chat where task originated |
| `created_at` | timestamp | When created |
| `updated_at` | timestamp | When last modified |
| `completed_at` | timestamp | When marked complete (nullable) |

**Indexes:**
- `idx_todo_items_user` on `user_id`
- `idx_todo_items_status` on `status`
- `idx_todo_items_priority` on `priority`

## API Endpoints

### GET /api/todos
Get all to-do items for a user.

**Query Parameters:**
- `includeCompleted` (boolean): Include completed items (default: false)

The user ID is derived from the authenticated request; clients cannot select another user's tasks.

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "title": "Implement feature X",
      "description": "Add support for...",
      "status": "in_progress",
      "priority": 10,
      "category": "feature",
      "tags": ["backend", "api"],
      "createdAt": "2026-01-18T...",
      "updatedAt": "2026-01-18T..."
    }
  ],
  "count": 1
}
```

### POST /api/todos
Create a new to-do item.

**Request Body:**
```json
{
  "title": "Fix bug in authentication",
  "description": "Users can't login with OAuth",
  "priority": 10,
  "category": "bug",
  "tags": ["auth", "urgent"]
}
```

### PATCH /api/todos/:id
Update a to-do item.

**Request Body:** (all fields optional)
```json
{
  "title": "Updated title",
  "status": "completed",
  "priority": 5
}
```

### POST /api/todos/:id/complete
Shortcut to mark a to-do as completed.

**Response:**
```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "status": "completed",
    "completedAt": "2026-01-18T..."
  }
}
```

### DELETE /api/todos/:id
Delete a to-do item permanently.

### POST /api/todos/reorder
Bulk update priorities for reordering.

**Request Body:**
```json
{
  "items": [
    { "id": "uuid1", "priority": 10 },
    { "id": "uuid2", "priority": 5 },
    { "id": "uuid3", "priority": 1 }
  ]
}
```

### GET /api/todos/stats
Get statistics about the to-do list.

**Response:**
```json
{
  "success": true,
  "data": {
    "total": 15,
    "pending": 8,
    "inProgress": 3,
    "completed": 4,
    "blocked": 0
  }
}
```

## Storage Layer

The storage layer follows the **Repository Pattern** with type-safe methods:

### Key Methods

```typescript
// Get active to-dos
const todos = await storage.getPendingTodoItems(userId);

// Create new to-do
const todo = await storage.createTodoItem({
  userId: 'guest',
  title: 'New task',
  priority: 5
});

// Update status
await storage.updateTodoItem(todoId, userId, { status: 'in_progress' });

// Mark complete
await storage.completeTodoItem(todoId, userId);

// Get statistics
const stats = await storage.getTodoStats(userId);
```

## Prompt Integration

The to-do list is automatically included in every AI prompt via the `PromptComposer` service.

### Format in Prompt

```markdown
# 📋 Master To-Do List

*These are your active tasks. Consider them when planning your actions.*

## 🚧 In Progress

- **Implement authentication** *(Priority: 10)* [feature]
  > Add OAuth2 support for Google and GitHub
  Tags: auth, backend

## ⏳ Pending

- **Fix bug in file upload** *(Priority: 8)* [bug]
  > Files over 10MB fail to upload
  
- **Write documentation** *(Priority: 3)* [docs]

## 🚫 Blocked

- **Deploy to production** *(Priority: 5)* [ops]
  > Waiting for SSL certificate approval
```

### How It Works

1. When `PromptComposer.compose()` is called with a `userId`
2. It calls `getSystemPrompt()` which internally calls `loadTodoList(userId)`
3. The to-do list is fetched from the database
4. Items are formatted as markdown and inserted into the system prompt
5. The prompt is sent to the LLM with the to-do list context

## Task Visibility

The task page and prompt composer read the current user's tasks directly from SQLite. No generated Markdown copy is maintained.

## Tool Documentation

The to-do management tools are documented in `prompts/tools.md`:

| Tool | Parameters | Description |
|------|------------|-------------|
| `todo_list` | none | Get all active to-do items |
| `todo_add` | `title`, `description?`, `priority?`, `category?`, `tags?` | Add a new to-do item |
| `todo_update` | `id`, `title?`, `description?`, `status?`, `priority?` | Update an existing to-do |
| `todo_complete` | `id` | Mark a to-do as completed |
| `todo_remove` | `id` | Delete a to-do item |
| `todo_reorder` | `items: [{id, priority}]` | Reorder multiple to-dos by priority |

## Usage Examples

### Creating a To-Do via API

```bash
curl -X POST http://localhost:5000/api/todos \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "guest",
    "title": "Implement user authentication",
    "description": "Add OAuth2 support for Google and GitHub",
    "priority": 10,
    "category": "feature",
    "tags": ["auth", "backend", "security"]
  }'
```

### Listing To-Dos

```bash
# Get only active items for the signed-in user
curl http://localhost:5000/api/todos

# Include completed items
curl http://localhost:5000/api/todos?includeCompleted=true
```

### Completing a To-Do

```bash
curl -X POST http://localhost:5000/api/todos/{todo-id}/complete \
  -H "Content-Type: application/json"
```

## Migration

To create the `todo_items` table in your database, run:

```bash
# Use the existing Drizzle schema
npm run db:push
```

## Benefits

1. **Persistence**: Tasks survive server restarts and are backed by SQLite
2. **Context Awareness**: AI always knows what tasks are pending
3. **Priority Guidance**: Higher priority items can influence AI decision-making
4. **Introspection**: Users can review and update tasks on the `/todos` page
5. **Flexibility**: Tags and categories allow for custom organization
6. **Type Safety**: Full TypeScript typing throughout the stack
7. **RESTful API**: Standard CRUD operations for easy integration

## Security Notes

- The API derives ownership from the authenticated request rather than accepting a user ID from the client.
- Read, update, completion, deletion, and reorder operations are scoped to that user.
- Inputs are validated using Zod schemas before database insertion or updates.

## Future Enhancements

- Tool handlers for AI to manage to-dos via natural language
- WebSocket notifications for real-time updates
- Recurring to-do items
- Dependencies between to-dos (blocked by relationships)
- Synchronization with external task managers
- Due dates and reminders
- Collaborative to-dos (multiple users)

## Files Modified/Created

### New Files
- `server/routes/todo.ts` - API endpoints
- `client/src/pages/todos.tsx` - User-facing task manager

### Modified Files
- `shared/schema.ts` - Added `todoItems` table schema
- `server/storage.ts` - Added to-do CRUD methods
- `server/routes/index.ts` - Registered todo router
- `server/services/prompt-composer.ts` - Integrated to-do list into prompts
- `prompts/tools.md` - Added tool documentation

## Conclusion

The master to-do list system is fully implemented and production-ready. It provides persistent task management with seamless integration into the AI's context, enabling better task prioritization and execution planning.
