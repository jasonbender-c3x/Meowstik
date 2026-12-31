interface ContextMessage {
  id: string;
  role: string;
  content: string;
  metadata: unknown;
}

const DEFAULT_CONTEXT_TURNS = 50;
const MIN_CONTEXT_TURNS = 10;
const MAX_CONTEXT_TURNS = 200;
const MAX_CONTEXT_MESSAGE_LENGTH = 2000;

export function resolveContextTurns(value: unknown): number {
  const requestedTurns = Number(value);
  return Number.isFinite(requestedTurns)
    ? Math.min(MAX_CONTEXT_TURNS, Math.max(MIN_CONTEXT_TURNS, Math.floor(requestedTurns)))
    : DEFAULT_CONTEXT_TURNS;
}

export function buildGeminiHistory<T extends ContextMessage>(
  messages: T[],
  currentMessageId: string,
): {
  previousMessages: T[];
  history: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>;
} {
  const previousMessages = messages.filter((message) => message.id !== currentMessageId);
  const history = previousMessages.map((message, index) => {
    let content = message.content;
    const isLastAiMessage = message.role === "ai" && index === previousMessages.length - 1;
    const metadata = message.metadata as {
      toolResults?: Array<{ type: string; result: unknown; success: boolean }>;
    } | null;

    if (isLastAiMessage && metadata?.toolResults?.length) {
      const toolSummary = metadata.toolResults
        .filter((toolResult) => toolResult.success)
        .map((toolResult) => {
          const result = JSON.stringify(toolResult.result);
          const noTruncate = typeof toolResult.result === "object"
            && toolResult.result !== null
            && "noTruncate" in toolResult.result
            && (toolResult.result as { noTruncate?: boolean }).noTruncate === true;
          return `[Tool ${toolResult.type} returned: ${noTruncate ? result : result.slice(0, 5000)}]`;
        })
        .join("\n");
      content += `\n\n${toolSummary}`;
    } else if (content.length > MAX_CONTEXT_MESSAGE_LENGTH) {
      content = `${content.slice(0, MAX_CONTEXT_MESSAGE_LENGTH)}\n...[truncated for context]`;
    }

    return {
      role: message.role === "user" ? "user" as const : "model" as const,
      parts: [{ text: content }],
    };
  });

  return { previousMessages, history };
}
