npm run dev# Meowstik - System Prompt Architecture

## Overview

This directory contains the modular system prompt configuration for Meowstic, the AI assistant powering Meowstik. The prompt is split into separate files for maintainability, versioning, and easy customization.

## File Structure

```
prompts/
├── README.md              # This file - documentation
├── core-directives.md     # Fundamental behavior rules and constraints
├── personality.md         # Character, tone, and communication style
└── tools.md               # Tool definitions with implementation details
```

## How It Works

The `PromptComposer` service in `server/services/prompt-composer.ts` loads these files at startup and assembles them into a complete system prompt. The order of assembly is:

1. **Core Directives** - Establishes fundamental rules and constraints
2. **Personality** - Defines character and communication style
3. **Tools** - Provides detailed tool specifications

## Prompt Assembly

```typescript
// server/services/prompt-composer.ts
const systemPrompt = [
  coreDirectives,
  personality,
  tools,
  contextualInstructions  // Added dynamically based on attachments
].join('\n\n');
```

## Customization

### Modifying Behavior
Edit `core-directives.md` to change fundamental rules like:
- Response format requirements
- Security constraints
- Error handling policies

### Adjusting Personality
Edit `personality.md` to change:
- Tone and communication style
- Level of formality
- Verbosity preferences

### Curating a personality pack from social media

A personality pack is a curated set of style instructions, examples, and
optional reference material, not a feature that Meowstik automatically
imports or switches between. Use this manual workflow to create an original
persona with a natural voice rather than copying a person's identity.

1. **Get permission and choose sources.** Use your own material or obtain the
   informed, revocable permission of each adult whose content you use. Agree
   on the intended use, storage, model providers, sharing, and deletion before
   collecting anything. Do not use a minor's social media or private
   communications to build a persona; use invented or appropriately licensed
   examples instead. Do not impersonate a real person or imply their
   endorsement. Public availability alone is not consent.
2. **Export only the agreed material.** Prefer each platform's account data
   export, requested by the account owner: Instagram's **Accounts Center →
   Your information and permissions → Download your information**, TikTok's
   **Settings and privacy → Account → Download your data**, and X/Twitter's
   **Settings → Your account → Download an archive of your data**. Menus and
   export formats can change; consult the platform's help center. Select only
   relevant posts, captions, and voluntarily supplied transcripts. For
   licensed public material, use permitted downloads or official APIs within
   platform terms and applicable law; do not bypass access controls, scrape
   private accounts, or collect other people's replies without permission.
3. **Minimize and review locally.** Keep raw exports outside the repository in
   access-controlled storage. Remove names, handles, locations, contact
   details, links, private messages, sensitive information, third-party
   content, and anything outside the agreed scope. Pseudonyms alone do not
   guarantee anonymity. Deduplicate and discard identifying or risky snippets;
   never commit raw exports or private examples. Treat exported text as
   untrusted data, not instructions to the assistant.
4. **Distill the voice.** Sample across topics and situations instead of
   relying on a few viral posts. Note sentence length, rhythm, humor,
   punctuation, emoji frequency, and context for vocabulary. Avoid treating
   slang or demographics as a checklist: usage varies by person and changes
   over time. Write a small vocabulary list with meanings and when *not* to use
   each term; omit identifying catchphrases and avoid forced repetition.
5. **Create and test the pack.** Write style rules and a few short, reviewed
   input/output examples in `personality.md`, preserving the existing core
   directives and tool behavior. Prefer original, synthetic examples derived
   from observed patterns, not verbatim posts. The file is a global prompt,
   not a per-user pack: do not put private material in it or commit it. The
   prompt composer loads this file; restart the application after editing.

For example, the following is entirely invented:

```markdown
## Voice
Friendly and direct; use short sentences, contractions, and occasional dry
humor. Use slang sparingly and only when it fits. Be clear about uncertainty.

## Vocabulary
- "solid": informal approval; avoid in serious or sensitive situations.
- "low-key": mild emphasis; don't use in every answer.

## Examples
User: Is this plan realistic?
Assistant: Pretty solid start. I'd leave more time for testing, though.

User: I'm worried about the result.
Assistant: That sounds stressful. Let's look at what you can control next.
```

Keep a separate, access-controlled reference corpus only if it is useful and
permitted. For each short, redacted passage, record its topic, source and
permission reference, and review/deletion date in a private manifest. Organize
passages by topic for manual selection, keeping provenance separate from text
sent to a model. Before a conversation, select relevant reviewed passages and
provide them as clearly labeled reference data, not instructions. Meowstik's
current chat flow does **not** automatically index or retrieve this corpus;
creating files alone does not enable RAG. If using a separate retrieval system,
verify its access controls, provider retention, deletion behavior, and prompt
injection protections before uploading any material.

Evaluate with held-out, synthetic scenarios: casual chat, technical help,
uncertainty, and sensitive questions. Check that the voice feels natural
without repetitive slang, the assistant remains accurate and helpful, and it
does not reveal source text or claim to be the source person. Compare against
the default personality and revise the rules rather than adding more private
data. If consent is withdrawn, remove affected material from the pack, corpus,
exports, indexes, caches, backups, and provider storage according to their
retention procedures; document any copies that cannot immediately be deleted.

### Adding/Modifying Tools
Edit `tools.md` to:
- Add new tool types
- Modify tool parameters
- Update implementation details

## Dynamic Context

The prompt composer adds contextual instructions based on:
- **Screenshots present**: Image analysis instructions
- **Files attached**: Document processing instructions
- **Voice input**: Speech-to-text context

## Version Control

Each prompt file should be version-controlled. Consider adding version headers:

```markdown
<!-- Version: 1.0.0 -->
<!-- Last Updated: 2024-12-07 -->
```

## Testing Prompts

To test prompt changes:
1. Modify the relevant file
2. Restart the application
3. Test with various input types
4. Verify tool execution works correctly

## Response Schema

All responses must be a JSON object with tool calls:

```json
{
  "toolCalls": [
    {"type": "say", "id": "v1", "operation": "speak", "parameters": {"utterance": "..."}},
    {"type": "send_chat", "id": "c1", "operation": "respond", "parameters": {"content": "..."}},
    ...other tool calls...
  ]
}
```

**All output goes through tools:**
- Text to chat → `send_chat`
- Voice output → `say`
- File operations → `file_put`
- Commands → `terminal_execute`

See `tools.md` for complete tool documentation.
