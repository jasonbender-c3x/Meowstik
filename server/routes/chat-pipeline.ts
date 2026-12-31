import type { FunctionCall } from "@google/genai";
import type { ToolCall } from "@shared/schema";

type RecallRole = "user" | "ai";

interface MessageToPersist {
  chatId: string;
  role: string;
  content: string;
}

interface PersistedMessage {
  id: string;
}

interface MessagePersistenceDependencies<Message extends MessageToPersist, Persisted extends PersistedMessage> {
  addMessage(message: Message): Promise<Persisted>;
  ingestMessage(message: {
    userId: string;
    chatId: string;
    messageId: string;
    role: RecallRole;
    content: string;
  }): Promise<unknown>;
}

export function createMessagePersistenceStage<
  Message extends MessageToPersist,
  Persisted extends PersistedMessage,
>(dependencies: MessagePersistenceDependencies<Message, Persisted>) {
  return async (message: Message, userId: string): Promise<Persisted> => {
    const savedMessage = await dependencies.addMessage(message);
    const recallRole: RecallRole = message.role === "user" ? "user" : "ai";
    void dependencies
      .ingestMessage({
        userId,
        chatId: message.chatId,
        messageId: savedMessage.id,
        role: recallRole,
        content: message.content,
      })
      .catch((error) => {
        console.error(
          `[Recall] Failed to ingest ${message.role} message ${savedMessage.id}:`,
          error,
        );
      });
    return savedMessage;
  };
}

interface GeminiStreamChunk {
  candidates?: Array<{
    content?: {
      parts?: Array<{ thought?: unknown }>;
    };
  }>;
  text?: string;
  functionCalls?: FunctionCall[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

export function createToolCalls(
  functionCalls: FunctionCall[],
  createId: (index: number) => string = (index) => `fc_${index}_${Date.now()}`,
): ToolCall[] {
  return functionCalls.map((functionCall, index) => ({
    id: createId(index),
    type: functionCall.name as ToolCall["type"],
    operation: functionCall.name || "execute",
    parameters: (functionCall.args as Record<string, unknown>) || {},
    priority: 0,
  }));
}

export async function collectGeminiTurn(
  stream: AsyncIterable<GeminiStreamChunk>,
  onText: (text: string) => void,
  textFilter?: { push(text: string): string; flush(): string },
): Promise<{
  fullResponse: string;
  cleanContentForStorage: string;
  functionCalls: NonNullable<GeminiStreamChunk["functionCalls"]>;
  usageMetadata?: GeminiStreamChunk["usageMetadata"];
}> {
  let fullResponse = "";
  let cleanContentForStorage = "";
  const functionCalls: NonNullable<GeminiStreamChunk["functionCalls"]> = [];
  let usageMetadata: GeminiStreamChunk["usageMetadata"];

  for await (const chunk of stream) {
    const thoughtText = chunk.candidates?.[0]?.content?.parts
      ?.map((part) => typeof part.thought === "string" ? part.thought : "")
      .join("") ?? "";
    if (thoughtText) {
      const thoughtChunk = `<thinking>${thoughtText}</thinking>\n\n`;
      fullResponse += thoughtChunk;
      cleanContentForStorage += thoughtChunk;
      onText(thoughtChunk);
    }

    const text = chunk.text || "";
    if (text) {
      fullResponse += text;
      const visible = textFilter ? textFilter.push(text) : text;
      cleanContentForStorage += visible;
      if (visible) onText(visible);
    }

    if (chunk.functionCalls?.length) functionCalls.push(...chunk.functionCalls);
    if (chunk.usageMetadata) usageMetadata = chunk.usageMetadata;
  }

  const remaining = textFilter?.flush() ?? "";
  cleanContentForStorage += remaining;
  if (remaining) onText(remaining);

  return { fullResponse, cleanContentForStorage, functionCalls, usageMetadata };
}

