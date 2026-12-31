import { useState, useRef, useEffect } from "react";
import type { Chat, Message } from "@shared/schema";
import { useTTS } from "@/contexts/tts-context";
import { companionBus } from "@/lib/companion-bus";
import { playSound } from "@/lib/soundboard";
import { StreamingSentenceSplitter, ThinkingTextFilter } from "./streamingSpeech";
import { SmallTalkCache } from "./smallTalkCache";
import { getRecentClientErrors, reportClientError } from "@/lib/client-error-reporter";

interface Attachment {
  id: string;
  filename: string;
  type: "file" | "screenshot";
  mimeType: string;
  size: number;
  preview?: string;
  dataUrl: string;
}

export interface TurnAwareness {
  contextTurns: number;
  contextMessages: number;
  maxLoopIterations: number;
  maxTotalTools: number;
  loopIteration?: number;
  remainingIterations?: number;
  totalToolsExecuted?: number;
  remainingTools?: number;
  nearingLimit?: boolean;
}

interface UseChatOptions {
  currentChatId: string | null;
  chats: Chat[];
  chatsLoaded: boolean;
  handleNewChat: () => Promise<string | null>;
  loadChats: (autoSelect?: boolean) => Promise<void>;
  setIsWorkbenchOpen: (open: boolean) => void;
  setWorkbenchTab: (tab: "editor" | "terminal") => void;
  onExecutionError?: (interactionId?: string, messageId?: string) => void;
}

function buildTempAIMessage(
  tempId: string,
  chatId: string,
  content: string,
  metadata?: any
): Message {
  return {
    id: tempId,
    chatId,
    role: "ai",
    content,
    createdAt: new Date(),
    metadata,
  } as unknown as Message;
}

export function upsertTempAIMessage(
  prev: Message[],
  tempId: string,
  chatId: string,
  content: string,
  metadata?: any
): Message[] {
  const nextTempMessage = buildTempAIMessage(tempId, chatId, content, metadata);
  const existingIndex = prev.findIndex((m) => m.id === tempId);
  if (existingIndex === -1) {
    return [...prev, nextTempMessage];
  }

  const nextMessages = [...prev];
  nextMessages[existingIndex] = nextTempMessage;
  return nextMessages;
}

export function useChat({
  currentChatId,
  chatsLoaded,
  handleNewChat,
  loadChats,
  setIsWorkbenchOpen,
  setWorkbenchTab,
  onExecutionError,
}: UseChatOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeGenerationIdRef = useRef(0);
  const smallTalkCacheRef = useRef(new SmallTalkCache());

  const {
    enqueueSpeech,
    enqueueAudio,
    stopSpeaking,
    shouldPlayHDAudio,
    unlockAudio,
    verbosityMode,
  } = useTTS();

  const [pendingEditorMessage, setPendingEditorMessage] = useState<
    string | null
  >(() => localStorage.getItem("meowstik-editor-send-message"));
  const [turnAwareness, setTurnAwareness] = useState<TurnAwareness | null>(null);

  // Drive companion "thinking" state while Gemini streams or executes tools
  useEffect(() => {
    if (isLoading) {
      companionBus.setActivity("chat", "thinking", "Thinking…");
    } else {
      companionBus.clearActivity("chat");
    }
    return () => {
      companionBus.clearActivity("chat");
    };
  }, [isLoading]);

  // Load messages when switching chats
  useEffect(() => {
    if (currentChatId) {
      loadChatMessages(currentChatId);
    }
  }, [currentChatId]);

  // Auto-send pending editor message once chats are loaded
  useEffect(() => {
    if (pendingEditorMessage && chatsLoaded && !isLoading) {
      const timer = setTimeout(async () => {
        try {
          await handleSendMessage(pendingEditorMessage, []);
          localStorage.removeItem("meowstik-editor-send-message");
          localStorage.removeItem("meowstik-editor-send-filename");
          setPendingEditorMessage(null);
        } catch (err) {
          console.error("[Editor Send] Failed to send message:", err);
        }
      }, 300);
      return () => clearTimeout(timer);
    }
// eslint-disable-next-line react-hooks/exhaustive-deps -- dependency is intentionally stable for this lifecycle effect
  }, [pendingEditorMessage, chatsLoaded, isLoading]);

  const loadChatMessages = async (
    chatId: string
  ): Promise<Message[] | undefined> => {
    try {
      const response = await fetch(`/api/chats/${chatId}?limit=30`, {
        credentials: "include",
      });
      if (response.ok) {
        const data = await response.json();
        const messagesWithMetadata = (data.messages || []).map((msg: any) => ({
          ...msg,
          metadata: msg.metadata || undefined,
        }));
        setMessages(messagesWithMetadata);
        setHasMoreMessages(data.hasMore || false);
        return messagesWithMetadata;
      }
    } catch (error) {
      console.error("Failed to load messages:", error);
    }
    return undefined;
  };

  const loadMoreMessages = async () => {
    if (!currentChatId || isLoadingMore || messages.length === 0) return;

    setIsLoadingMore(true);
    try {
      const oldestMessageId = messages[0]?.id;
      const response = await fetch(
        `/api/chats/${currentChatId}/messages?limit=30&before=${oldestMessageId}`,
        { credentials: "include" }
      );
      if (response.ok) {
        const data = await response.json();
        const olderMessages = (data.messages || []).map((msg: any) => ({
          ...msg,
          metadata: msg.metadata || undefined,
        }));
        setMessages((prev) => [...olderMessages, ...prev]);
        setHasMoreMessages(data.hasMore || false);
      }
    } catch (error) {
      console.error("Failed to load older messages:", error);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleSendMessage = async (
    content: string,
    attachments: Attachment[] = []
  ) => {
    console.log(
      "[handleSendMessage] Starting with content:",
      content.substring(0, 50)
    );

    const generationId = ++activeGenerationIdRef.current;
    const isStaleGeneration = () => generationId !== activeGenerationIdRef.current;
    let tempAIMessageId = `temp-ai-pending-${generationId}`;
    setIsLoading(true);
    stopSpeaking();
    try {
      await unlockAudio();
    } catch (e) {
      console.warn("[handleSendMessage] Audio unlock failed:", e);
    }

    if (isStaleGeneration()) return;

    try {
      let chatId = currentChatId;

      if (abortControllerRef.current) {
        console.log("[handleSendMessage] Aborting previous in-flight generation");
        abortControllerRef.current.abort();
      }

      if (!chatId) {
        console.log("[handleSendMessage] No chat ID, creating new chat...");
        const newChatId = await handleNewChat();
        if (!newChatId) {
          console.error("[handleSendMessage] Failed to create chat");
          setIsLoading(false);
          return;
        }
        chatId = newChatId;
        // Clear messages for the brand-new chat (mirrors original handleNewChat behaviour)
        setMessages([]);
        console.log("[handleSendMessage] Created new chat:", chatId);
      }
      tempAIMessageId = `temp-ai-${chatId}-${generationId}`;

      const tempUserMessage = {
        id: `temp-${Date.now()}`,
        chatId: chatId,
        role: "user",
        content,
        createdAt: new Date(),
        metadata: null,
      } as unknown as Message;
      setMessages((prev) => [...prev, tempUserMessage]);
      const bridge = smallTalkCacheRef.current.consume(chatId);
      let bridgePending = !!bridge && shouldPlayHDAudio();
      if (bridgePending && bridge) enqueueSpeech(bridge);
      const handoffBridge = () => {
        if (bridgePending) {
          stopSpeaking();
          bridgePending = false;
        }
      };

      const storedSettings = localStorage.getItem("meowstic-settings");
      const parsedSettings = storedSettings ? JSON.parse(storedSettings) : {};
      const modelMode = parsedSettings.model || "pro";

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      const response = await fetch(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: abortController.signal,
        body: JSON.stringify({
          content,
          model: modelMode,
          verbosityMode,
          knowledgeConversationTurns: parsedSettings.knowledgeConversationTurns,
          clientTtsEnabled:
            parsedSettings.voiceEnabled !== false && verbosityMode !== "mute",
          attachments: attachments.map((a) => ({
            filename: a.filename,
            type: a.type,
            mimeType: a.mimeType,
            size: a.size,
            dataUrl: a.dataUrl,
          })),
          clientErrors: getRecentClientErrors(),
        }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          console.error("[Chat] Authentication failed - redirecting to login");
          window.location.href = "/login";
          return;
        }
        const errorText = await response.text();
        console.error("[Chat] Message failed:", response.status, errorText);
        throw new Error(`Failed to send message: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error("No response body");
      }

      let aiMessageContent = "";
      let buffer = "";
      let streamMetadata: any = null;
      let speechEventsReceived = 0;
      let serverSpeech = false;

      // HD speech chunks go through the shared tts-context queue; there is
      // no local queue and no generated fallback audio.

      const speechSplitter = new StreamingSentenceSplitter(verbosityMode);
      const thinkingTextFilter = new ThinkingTextFilter();
      const enqueueStreamed = (sentences: string[]) => {
        if (
          speechEventsReceived > 0 ||
          serverSpeech ||
          isStaleGeneration() ||
          !shouldPlayHDAudio()
        ) {
          return;
        }
        for (const sentence of sentences) {
          enqueueSpeech(sentence);
        }
      };

      const SSE_INACTIVITY_TIMEOUT_MS = 30_000;
      let sseTimeoutId: ReturnType<typeof setTimeout> | null = null;
      const resetSseTimeout = () => {
        if (sseTimeoutId !== null) clearTimeout(sseTimeoutId);
        sseTimeoutId = setTimeout(() => {
          console.warn("[SSE] Inactivity timeout — forcing stream completion");
          if (!isStaleGeneration()) {
            setIsLoading(false);
          }
        }, SSE_INACTIVITY_TIMEOUT_MS);
      };
      resetSseTimeout();

      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        resetSseTimeout();

        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6));
              if (isStaleGeneration()) {
                continue;
              }

              if (data.turnAwareness) {
                setTurnAwareness(data.turnAwareness as TurnAwareness);
              }

              if (data.error && data.errorType === "ai_error_response") {
                console.error(
                  "[Chat] AI returned error response:",
                  data.message
                );
                const errorContent = `⚠️ **Error:** ${data.message}\n\n${data.details || ""}`;
                aiMessageContent = errorContent;
                setMessages((prev) =>
                  upsertTempAIMessage(
                    prev,
                    tempAIMessageId,
                    chatId,
                    aiMessageContent
                  )
                );
                continue;
              }

              if (data.serverSpeech) serverSpeech = true;

              if (data.text) {
                const answerText = thinkingTextFilter.push(data.text);
                if (answerText.trim()) handoffBridge();
                aiMessageContent += data.text;
                if (!data.speechText && answerText) enqueueStreamed(speechSplitter.push(answerText));
                setMessages((prev) =>
                  upsertTempAIMessage(
                    prev,
                    tempAIMessageId,
                    chatId,
                    aiMessageContent
                  )
                );
              }

              if (data.finalContent !== undefined) {
                aiMessageContent = data.finalContent;
                setMessages((prev) =>
                  upsertTempAIMessage(
                    prev,
                    tempAIMessageId,
                    chatId,
                    aiMessageContent
                  )
                );
              }

              if (data.speech) {
                handoffBridge();
                const speechData = data.speech as {
                  utterance: string;
                  audioGenerated?: boolean;
                  audioBase64?: string;
                  mimeType?: string;
                  duration?: number;
                  streaming?: boolean;
                  index?: number;
                };
                speechEventsReceived++;
                const hdPermitted = shouldPlayHDAudio();

                console.log(
                  `[TTS] Incoming speech event #${speechEventsReceived}:`,
                  {
                    streaming: speechData.streaming,
                    audioGenerated: speechData.audioGenerated,
                    hasAudio: !!speechData.audioBase64,
                    hdPermitted,
                    utterance: speechData.utterance?.substring(0, 30) + "...",
                  }
                );

                if (
                  speechData.audioGenerated &&
                  speechData.audioBase64 &&
                  hdPermitted &&
                  !isStaleGeneration()
                ) {
                  console.log("[TTS] Queueing HD audio for playback");
                  enqueueAudio(
                    speechData.audioBase64,
                    speechData.mimeType || "audio/mpeg"
                  );
                } else if (speechData.audioGenerated === false) {
                  // No fallback audio is generated; the utterance text is
                  // already in the chat.
                  console.warn(
                    "[TTS] Speech audio was not generated; not generating fallback audio"
                  );
                }
              }

              if (data.openUrl) {
                console.log(
                  "[OPEN_URL] Received openUrl event:",
                  data.openUrl
                );
                const openUrlData = data.openUrl as { url: string };
                if (openUrlData.url) {
                  try {
                    console.log(
                      "[OPEN_URL] Opening URL in new tab:",
                      openUrlData.url
                    );
                    window.open(openUrlData.url, "_blank");
                    console.log(
                      "[OPEN_URL] ✓ Successfully triggered window.open()"
                    );
                  } catch (err) {
                    console.error("[OPEN_URL] Error opening URL:", err);
                  }
                }
              }

              if (data.soundboard) {
                const { sound, volume } = data.soundboard as {
                  sound: string;
                  volume?: number;
                };
                console.log(`[SOUNDBOARD] Playing: ${sound}`);
                playSound(sound, volume ?? 0.8);
              }

              if (data.metadata) {
                streamMetadata = data.metadata;

                if (streamMetadata.toolResults) {
                  for (const toolResult of streamMetadata.toolResults) {
                    if (
                      toolResult.type === "send_chat" &&
                      toolResult.success &&
                      toolResult.result
                    ) {
                      const { content } = toolResult.result as {
                        content: string;
                      };
                      void content;
                    }

                    if (
                      toolResult.type === "file_put" &&
                      toolResult.success &&
                      toolResult.result
                    ) {
                      const result = toolResult.result as {
                        path: string;
                        destination: string;
                        content: string;
                        mimeType?: string;
                      };
                      if (result.destination === "editor" && result.content) {
                        const filename =
                          result.path.split("/").pop() || "untitled";
                        const ext =
                          filename.split(".").pop()?.toLowerCase() || "";
                        const langMap: Record<string, string> = {
                          js: "javascript",
                          ts: "typescript",
                          tsx: "typescript",
                          jsx: "javascript",
                          py: "python",
                          css: "css",
                          html: "html",
                          json: "json",
                          md: "markdown",
                          sql: "sql",
                        };
                        const language = langMap[ext] || "plaintext";

                        localStorage.setItem(
                          "meowstik-editor-llm-code",
                          result.content
                        );
                        localStorage.setItem(
                          "meowstik-editor-llm-language",
                          language
                        );
                        localStorage.setItem(
                          "meowstik-editor-llm-filename",
                          filename
                        );
                        window.dispatchEvent(
                          new CustomEvent("meowstik-editor-llm-update")
                        );
                        setIsWorkbenchOpen(true);
                        setWorkbenchTab("editor");
                        console.log(
                          `[Chat] File saved to editor canvas: ${filename}`
                        );
                      }
                    }
                  }
                }

                setMessages((prev) => {
                  return upsertTempAIMessage(
                    prev,
                    tempAIMessageId,
                    chatId,
                    aiMessageContent,
                    streamMetadata
                  );
                });
              }

              if (data.done) {
                if (isStaleGeneration()) {
                  continue;
                }
                console.log("[SSE] Done event received");
                smallTalkCacheRef.current.set(chatId, data.nextTurnSmallTalk);
                const failedToolResults = (data.toolResults || []).filter(
                  (toolResult: { success?: boolean }) => toolResult.success === false,
                );
                if (failedToolResults.length > 0) {
                  onExecutionError?.(data.debugInteractionId, data.debugMessageId);
                }
                if (sseTimeoutId !== null) {
                  clearTimeout(sseTimeoutId);
                  sseTimeoutId = null;
                }
                setIsLoading(false);
                const remainingText = thinkingTextFilter.flush();
                if (remainingText.trim()) handoffBridge();
                if (remainingText) enqueueStreamed(speechSplitter.push(remainingText));
                enqueueStreamed(speechSplitter.flush());

                // No fallback audio: if no speech events arrived, the reply
                // text stands on its own.

                if (data.savedMessage) {
                  console.log(
                    "[SSE] Replacing temp message with saved message:",
                    data.savedMessage.id
                  );
                  setMessages((prev) => {
                    const filtered = prev.filter(
                      (m) => m.id !== tempAIMessageId
                    );
                    return [
                      ...filtered,
                      {
                        id: data.savedMessage.id,
                        chatId: chatId,
                        role: data.savedMessage.role,
                        content: data.savedMessage.content,
                        createdAt: new Date(data.savedMessage.createdAt),
                        metadata: data.savedMessage.metadata,
                      } as unknown as Message & { metadata?: any },
                    ];
                  });

                  if (data.pendingAutoexec) {
                    pollForAutoexecResult(chatId, data.savedMessage.id);
                  }
                } else {
                  console.warn(
                    "[SSE] No savedMessage in done event, falling back to full reload"
                  );
                  const updatedMessages = await loadChatMessages(chatId);

                  if (data.pendingAutoexec && updatedMessages) {
                    const aiMessage = updatedMessages.find(
                      (m: Message) => m.role === "ai" && m.metadata
                    );
                    if (aiMessage) {
                      pollForAutoexecResult(chatId, aiMessage.id);
                    }
                  }
                }

                await loadChats();
              }
            } catch (e) {
              console.error("Error parsing SSE data:", e);
            }
          }
        }
      }
      if (
        abortControllerRef.current &&
        abortControllerRef.current.signal === abortController.signal
      ) {
        abortControllerRef.current = null;
      }
      if (sseTimeoutId !== null) {
        clearTimeout(sseTimeoutId);
        sseTimeoutId = null;
      }
    } catch (error: any) {
      if (error.name === "AbortError") {
        console.log("[handleSendMessage] Request aborted by user");
      } else {
        console.error("[handleSendMessage] Failed to send message:", error);
        reportClientError(error, "chat.send");
      }
      if (
        abortControllerRef.current &&
        abortControllerRef.current.signal.aborted
      ) {
        abortControllerRef.current = null;
      }
      if (!isStaleGeneration()) {
        setIsLoading(false);
      }
    } finally {
      setTimeout(() => {
        setIsLoading((current) => {
          if (isStaleGeneration()) {
            return current;
          }
          if (current) {
            console.warn(
              "[handleSendMessage] Force clearing loading state after timeout"
            );
            return false;
          }
          return current;
        });
      }, 60000);
    }
  };

  const handleStopGeneration = () => {
    console.log("[handleStopGeneration] Stop button clicked");
    activeGenerationIdRef.current += 1;
    stopSpeaking();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
  };

  const pollForAutoexecResult = async (
    chatId: string,
    messageId: string
  ) => {
    const maxAttempts = 30;
    const pollInterval = 1000;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await fetch(
          `/api/messages/${messageId}/metadata`,
          { credentials: "include" }
        );
        if (response.ok) {
          const data = await response.json();

          if (data.hasAutoexecResult) {
            await loadChatMessages(chatId);

            const autoexec = data.metadata.autoexecResult;
            const followUpContent = `[Terminal Output]\nCommand: ${autoexec.command}\nExit Code: ${autoexec.exitCode}\nOutput:\n\`\`\`\n${autoexec.output || "(no output)"}\n\`\`\`\n\nPlease review the terminal output and respond accordingly.`;

            await handleSendMessage(followUpContent, []);
            return;
          }
        }
      } catch (error) {
        console.error("Error polling for autoexec result:", error);
      }

      await new Promise((resolve) => setTimeout(resolve, pollInterval));
    }

    console.warn("Autoexec polling timed out");
  };

  return {
    messages,
    setMessages,
    isLoading,
    turnAwareness,
    hasMoreMessages,
    isLoadingMore,
    loadChatMessages,
    loadMoreMessages,
    handleSendMessage,
    handleStopGeneration,
  };
}
