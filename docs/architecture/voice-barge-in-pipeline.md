# Voice Barge-In & Gemini DOM Orchestration Pipeline

## The Vision: "The Borg Queen & The General"
Meowstik acts as the overarching persona, orchestrator, and HMI (Human-Machine Interface) — the "Borg Queen." Gemini acts as the heavy-lifting general who executes complex logic, commands worker sub-agents, and processes vast amounts of data. 

Instead of typing, Jason interfaces vocally. Meowstik captures the intent, clarifies it, and routes the tasks to Gemini or specific CLIs.

## The Pipeline Architecture
To achieve real-time, fluid, human-like conversation, we bypass traditional wait-for-full-response patterns.

1. **DOM Injection / Execution:** Meowstik programmatically injects text (including `@mcp-connector` invocations) directly into the Gemini website DOM or API and submits the request.
2. **Streaming & Chunking:** As Gemini generates output, it is captured dynamically.
3. **Paragraph-by-Paragraph TTS:** A Python script ingests the streamed text and processes it into HD voice chunk-by-chunk (e.g., sentence or paragraph level) rather than waiting for the entire response.
4. **Hardware-Assisted Barge-in:** 
   - Using array noise cancellation, the microphone filters out the TTS audio output.
   - Jason can "barge in" at any time with commands like: `skip`, `next paragraph`, `stop`, `pause`, `go back`, `summarize`, or `explain in more detail`.
5. **Instant Interrupt:** When a barge-in command is detected, the Python script instantly flushes the TTS audio queue, cutting off the speech mid-sentence, and Meowstik processes the new command.

## Context & Origins
*From a conversation on Dec 14, 2026:*
Jason designed this to mirror natural human conversation. By saving all Gemini and Meowstik chat logs to the same NotebookLM backend, both entities share a single continuous memory pool. The goal is a completely hands-free, high-efficiency development and ideation environment, catering to a flow state where speech and intent instantly become code and action.
