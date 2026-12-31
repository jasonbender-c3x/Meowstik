# Gemini discussion-thread access

## Scope

The first concrete Galatea feature is a read-only browser-extension adapter for the user’s authenticated Gemini Workspace discussion threads.

This is not a replacement Gemini client and does not require a new model integration. The extension adds organization and capture around the existing page:

- discover visible discussion threads;
- read user-approved thread content;
- retain stable page URLs or route references;
- add local folders, semantic labels, notes, and bookmarks;
- pass normalized thread records to the side panel or local Node.js service.

NotebookLM is a separate capability and may be reached through an MCP server later. It is not a dependency for this first slice.

## Adapter boundary

```text
Gemini Workspace tab
  -> content script: page observation and approved extraction
  -> background worker: tab/session coordination
  -> side panel: browse, organize, and approve
  -> local node: optional indexing and workflow execution
```

The content script should use semantic signals—accessible names, links, headings, buttons, and visible text—rather than relying on one fixed set of generated DOM IDs. Google’s UI can change, so selectors belong in a versioned adapter module with diagnostics when the page shape is unknown.

## Read-only first

The initial adapter must not send messages, delete conversations, change account settings, or export all content silently. Any capture beyond the currently visible thread requires an explicit user action. The extension must not read passwords, OAuth tokens, or unrelated tabs.

## Initial record shape

```ts
type DiscussionThreadRecord = {
  source: "gemini-workspace";
  title: string;
  url: string;
  observedAt: string;
  labels: string[];
  content?: string;
  sourceTabId?: number;
};
```

The organization overlay is local-first. Drive synchronization can be added later using a private application-data location, without making Drive or a remote server a prerequisite for reading threads.

The current Meowstik extension exposes the first read-only command through the background worker:

```text
get_gemini_discussion_threads
  -> active tab
  -> content/gemini-thread-adapter.js
  -> normalized thread records
```

The adapter is intentionally conservative and currently recognizes visible links on `gemini.google.com` whose paths look like Gemini app or chat routes. It is an initial seam, not a claim that Google’s DOM is stable; selector diagnostics and Workspace-specific route validation remain follow-up work.
