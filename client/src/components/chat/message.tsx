import { format } from "date-fns";
import { useCallback, useMemo, useState } from "react";
import { renderMarkdown } from "@/lib/markdown";
import { useTTS } from "@/contexts/tts-context";
import { Crown } from "lucide-react";
import {
  ToolActivityIndicator,
  toolResultsToActivities,
} from "@/components/chat/tool-activity";

interface ChatMessageProps {
  id?: string;
  chatId?: string;
  messageRole: "user" | "ai" | "assistant" | "system";
  content: string;
  createdAt?: string | number | Date | null;
  isThinking?: boolean;
  metadata?: any;
  promptSnapshot?: any;
  feedback?: string | null;
}

export function ChatMessage({
  messageRole,
  content,
  createdAt,
  isThinking,
  metadata,
}: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const [isSpeakingLocal, setIsSpeakingLocal] = useState(false);
  const { speak, stopSpeaking } = useTTS();

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(content).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [content]);

  const handleSpeak = useCallback(() => {
    if (isSpeakingLocal) {
      stopSpeaking();
      setIsSpeakingLocal(false);
    } else {
      setIsSpeakingLocal(true);
      speak(content).then(() => setIsSpeakingLocal(false)).catch(() => setIsSpeakingLocal(false));
    }
  }, [isSpeakingLocal, content, speak, stopSpeaking]);

  const isAI = messageRole === "ai" || messageRole === "assistant";

  const bgClass = messageRole === "user" ? "bg-background" : messageRole === "system" ? "bg-muted/50" : "bg-card";
  // The human here is the Unicreator, not a generic "user": a crown badge,
  // not an emoji. Internal role strings stay "user"; this is display only.
  const avatar = isAI ? (
    "😻"
  ) : messageRole === "system" ? (
    "⚙️"
  ) : (
    <span
      role="img"
      aria-label="Unicreator"
      title="Unicreator"
      className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-primary"
    >
      <Crown className="h-4 w-4" aria-hidden="true" />
    </span>
  );

  const htmlContent = useMemo(() => renderMarkdown(content), [content]);
  const toolActivities = useMemo(
    () => (isAI ? toolResultsToActivities(metadata?.toolResults) : []),
    [isAI, metadata?.toolResults],
  );

  const timestamp = useMemo(() => {
    if (!createdAt) return "";
    let d: Date;
    if (createdAt instanceof Date) {
      d = createdAt;
    } else {
      const num = Number(createdAt);
      if (!isNaN(num)) {
        // DB stores ms (unixepoch() * 1000). Guard against accidental double-multiply:
        // if value is so large it implies year > 3000, it was stored as µs — divide by 1000.
        const ms = num > 32503680000000 ? Math.round(num / 1000) : num;
        d = new Date(ms);
      } else {
        d = new Date(String(createdAt));
      }
    }
    if (isNaN(d.getTime()) || d.getFullYear() > 3000 || d.getFullYear() < 2000) return "Just now";
    return format(d, "MMM d yyyy, h:mm a");
  }, [createdAt]);

  return (
    <div className={`${bgClass} px-4 py-3 flex gap-3`}>
      <div className="text-xl w-8 shrink-0">{avatar}</div>
      <div className="flex-1 min-w-0">
        {isThinking ? (
          <div className="flex items-center gap-2" role="status" aria-label="Thinking">
            <div className="flex gap-1" aria-hidden="true">
              {[0, 150, 300].map((delay) => (
                <span key={delay} className="h-2 w-2 rounded-full bg-primary animate-bounce motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
              ))}
            </div>
            <span className="text-sm text-muted-foreground">Thinking</span>
          </div>
        ) : (
          <>
            {toolActivities.length > 0 && (
              <ToolActivityIndicator
                activities={toolActivities}
                variant="message"
                defaultExpanded={false}
              />
            )}
            <div
              className="prose prose-sm dark:prose-invert max-w-none text-foreground break-words [&_code]:whitespace-pre-wrap [&_code]:break-words [&_pre]:whitespace-pre-wrap [&_pre]:break-words"
              dangerouslySetInnerHTML={{ __html: htmlContent }}
            />
          </>
        )}
        {!isThinking && <div className="flex items-center gap-2 mt-1.5">
          <span className="text-xs text-muted-foreground">{timestamp}</span>
          <div className="flex-1" />
          <button onClick={handleCopy} className="text-xs text-muted-foreground hover:text-foreground bg-transparent border-0 cursor-pointer p-0">
            {copied ? "✓ Copied" : "Copy"}
          </button>
          <button onClick={handleSpeak} className="text-xs text-muted-foreground hover:text-foreground bg-transparent border-0 cursor-pointer p-0">
            {isSpeakingLocal ? "Stop" : "Speak"}
          </button>
        </div>}
      </div>
    </div>
  );
}

export default ChatMessage;
