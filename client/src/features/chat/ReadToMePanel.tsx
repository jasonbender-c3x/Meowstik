import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  Pause,
  Play,
  SkipForward,
  Trash2,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { extractUrls, splitTextForSpeech, type ReadingControl } from "./readToMe";

type ReadingItem = {
  id: string;
  title: string;
  text: string;
  status: "loading" | "ready" | "playing" | "bookmarked" | "error" | "done";
  sourceType?: "article" | "pdf" | "youtube" | "text";
  limitedAccess?: boolean;
  error?: string;
};

const STORAGE_KEY = "meowstik-read-to-me-queue";
const CONTROL_EVENT = "meowstik:read-to-me-control";
const URL_EVENT = "meowstik:read-to-me-url";
const TEXT_EVENT = "meowstik:read-to-me-text";

function readSavedQueue(): ReadingItem[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const items = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(items)) return [];
    return items
      .filter((item) => item && typeof item.id === "string" && typeof item.text === "string")
      .map((item) => item.status === "playing"
        ? { ...item, status: "ready" }
        : item.status === "loading"
          ? { ...item, status: "error", error: "Extraction was interrupted. Add this link again." }
          : item);
  } catch {
    return [];
  }
}

export function dispatchReadingControl(command: ReadingControl) {
  window.dispatchEvent(new CustomEvent(CONTROL_EVENT, { detail: { command } }));
}

export function dispatchReadingUrl(url: string) {
  window.dispatchEvent(new CustomEvent(URL_EVENT, { detail: { url } }));
}

export function dispatchReadingText(text: string) {
  window.dispatchEvent(new CustomEvent(TEXT_EVENT, { detail: { text } }));
}

export function ReadToMePanel({
  onSummarize,
}: {
  onSummarize: (title: string, text: string) => void | Promise<void>;
}) {
  const [items, setItems] = useState<ReadingItem[]>(readSavedQueue);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState("");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [rate, setRate] = useState(1);
  const [completedId, setCompletedId] = useState<string | null>(null);
  const itemsRef = useRef(items);
  const currentIdRef = useRef<string | null>(null);
  const chunksRef = useRef<string[]>([]);
  const chunkIndexRef = useRef(0);
  const generationRef = useRef(0);
  const rateRef = useRef(rate);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const playNextQueuedRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    itemsRef.current = items;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  useEffect(() => {
    rateRef.current = rate;
    if (utteranceRef.current) utteranceRef.current.rate = rate;
  }, [rate]);

  const updateItems = useCallback((update: (previous: ReadingItem[]) => ReadingItem[]) => {
    setItems((previous) => {
      const next = update(previous);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const speakNextChunk = useCallback((generation: number) => {
    if (generation !== generationRef.current) return;
    const text = chunksRef.current[chunkIndexRef.current];
    if (!text) {
      const finishedId = currentIdRef.current;
      if (finishedId) {
        updateItems((previous) =>
          previous.map((item) => item.id === finishedId ? { ...item, status: "done" } : item),
        );
        setCompletedId(finishedId);
      }
      currentIdRef.current = null;
      setCurrentId(null);
      setPaused(false);
      window.setTimeout(() => playNextQueuedRef.current(), 0);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utteranceRef.current = utterance;
    utterance.rate = rateRef.current;
    utterance.lang = "en-US";
    utterance.onend = () => {
      if (generation !== generationRef.current) return;
      utteranceRef.current = null;
      chunkIndexRef.current += 1;
      speakNextChunk(generation);
    };
    utterance.onerror = (event) => {
      if (generation !== generationRef.current || event.error === "canceled") return;
      utteranceRef.current = null;
      setPaused(true);
    };
    window.speechSynthesis.speak(utterance);
  }, [updateItems]);

  const startItem = useCallback((item: ReadingItem) => {
    if (!["ready", "bookmarked"].includes(item.status) || !("speechSynthesis" in window)) return;
    if (currentIdRef.current && currentIdRef.current !== item.id) {
      const previousId = currentIdRef.current;
      updateItems((previous) =>
        previous.map((candidate) => candidate.id === previousId
          ? { ...candidate, status: "done" }
          : candidate),
      );
    }
    window.speechSynthesis.cancel();
    generationRef.current += 1;
    const generation = generationRef.current;
    chunksRef.current = splitTextForSpeech(item.text);
    chunkIndexRef.current = 0;
    currentIdRef.current = item.id;
    setCurrentId(item.id);
    updateItems((previous) =>
      previous.map((candidate) => candidate.id === item.id
        ? { ...candidate, status: "playing" }
        : candidate),
    );
    setCompletedId(null);
    setPaused(false);
    setExpanded(true);
    window.setTimeout(() => speakNextChunk(generation), 0);
  }, [speakNextChunk, updateItems]);

  const playNextQueued = useCallback(() => {
    if (currentIdRef.current) return;
    const next = itemsRef.current.find((item) => item.status === "loading" || item.status === "ready");
    if (next?.status === "ready") startItem(next);
  }, [startItem]);

  useEffect(() => {
    playNextQueuedRef.current = playNextQueued;
  }, [playNextQueued]);

  const addUrl = useCallback(async (url: string) => {
    const id = crypto.randomUUID();
    const pending: ReadingItem = {
      id,
      title: url,
      text: "",
      status: "loading",
    };
    updateItems((previous) => [...previous, pending]);
    setExpanded(true);
    try {
      const response = await fetch("/api/read-to-me/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ url }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not read this link.");
      const readyItem: ReadingItem = {
        ...pending,
        title: result.title || url,
        text: result.text,
        status: "ready",
        sourceType: result.sourceType,
        limitedAccess: result.limitedAccess,
      };
      updateItems((previous) => previous.map((item) => item.id === id ? readyItem : item));
      window.setTimeout(playNextQueued, 0);
    } catch (error) {
      updateItems((previous) =>
        previous.map((item) => item.id === id
          ? { ...item, status: "error", error: error instanceof Error ? error.message : "Could not read this link." }
          : item),
      );
    }
  }, [playNextQueued, updateItems]);

  const addText = useCallback((title: string, text: string) => {
    const item: ReadingItem = {
      id: crypto.randomUUID(),
      title,
      text: text.trim(),
      status: "ready",
      sourceType: "text",
    };
    updateItems((previous) => [...previous, item]);
    setExpanded(true);
    window.setTimeout(playNextQueued, 0);
  }, [playNextQueued, updateItems]);

  const skipCurrent = useCallback(() => {
    const skippedId = currentIdRef.current;
    generationRef.current += 1;
    window.speechSynthesis.cancel();
    if (skippedId) {
      updateItems((previous) =>
        previous.map((item) => item.id === skippedId ? { ...item, status: "done" } : item),
      );
    }
    currentIdRef.current = null;
    setCurrentId(null);
    setPaused(false);
    setCompletedId(null);
    window.setTimeout(playNextQueued, 0);
  }, [playNextQueued, updateItems]);

  const skipSection = useCallback(() => {
    if (!currentIdRef.current) return;
    generationRef.current += 1;
    window.speechSynthesis.cancel();
    chunkIndexRef.current += 1;
    const generation = generationRef.current;
    window.setTimeout(() => speakNextChunk(generation), 0);
  }, [speakNextChunk]);

  const bookmarkCurrent = useCallback(() => {
    const id = currentIdRef.current;
    if (!id) return;
    generationRef.current += 1;
    window.speechSynthesis.cancel();
    updateItems((previous) =>
      previous.map((item) => item.id === id ? { ...item, status: "bookmarked" } : item),
    );
    currentIdRef.current = null;
    setCurrentId(null);
    setPaused(false);
    window.setTimeout(playNextQueued, 0);
  }, [playNextQueued, updateItems]);

  const pauseReading = useCallback(() => {
    if (!currentIdRef.current) return;
    generationRef.current += 1;
    window.speechSynthesis.cancel();
    setPaused(true);
  }, []);

  const resumeReading = useCallback(() => {
    const id = currentIdRef.current;
    const item = itemsRef.current.find((candidate) => candidate.id === id);
    if (!item) return playNextQueued();
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setPaused(false);
      return;
    }
    const generation = ++generationRef.current;
    setPaused(false);
    window.setTimeout(() => speakNextChunk(generation), 0);
  }, [playNextQueued, speakNextChunk]);

  const summarizeRemaining = useCallback(() => {
    const item = itemsRef.current.find((candidate) => candidate.id === currentIdRef.current);
    if (!item) return;
    const remaining = chunksRef.current.slice(chunkIndexRef.current).join(" ");
    generationRef.current += 1;
    window.speechSynthesis.cancel();
    updateItems((previous) =>
      previous.map((candidate) => candidate.id === item.id ? { ...candidate, status: "done" } : candidate),
    );
    currentIdRef.current = null;
    setCurrentId(null);
    setPaused(false);
    setCompletedId(item.id);
    void Promise.resolve(onSummarize(item.title, remaining.slice(0, 25_000)))
      .catch(() => undefined)
      .finally(() => window.setTimeout(playNextQueued, 0));
  }, [onSummarize, playNextQueued, updateItems]);

  useEffect(() => {
    const onURL = (event: Event) => {
      const url = (event as CustomEvent<{ url: string }>).detail?.url;
      if (url) void addUrl(url);
    };
    const onText = (event: Event) => {
      const text = (event as CustomEvent<{ text: string }>).detail?.text;
      if (text?.trim()) addText("Pasted text", text);
    };
    const onControl = (event: Event) => {
      const command = (event as CustomEvent<{ command: ReadingControl; question?: string }>).detail;
      if (command?.command === "pause") pauseReading();
      else if (command?.command === "resume") resumeReading();
      else if (command?.command === "skip") skipCurrent();
      else if (command?.command === "skip-section") skipSection();
      else if (command?.command === "bookmark") bookmarkCurrent();
      else if (command?.command === "summarize") summarizeRemaining();
      else if (command?.command === "slower") setRate((previous) => Math.max(0.65, previous - 0.15));
      else if (command?.command === "faster") setRate((previous) => Math.min(1.5, previous + 0.15));
      else if (command?.question) {
        pauseReading();
        window.setTimeout(resumeReading, 1000);
      }
    };
    window.addEventListener(URL_EVENT, onURL);
    window.addEventListener(TEXT_EVENT, onText);
    window.addEventListener(CONTROL_EVENT, onControl);
    return () => {
      window.removeEventListener(URL_EVENT, onURL);
      window.removeEventListener(TEXT_EVENT, onText);
      window.removeEventListener(CONTROL_EVENT, onControl);
      generationRef.current += 1;
      window.speechSynthesis.cancel();
    };
  }, [addText, addUrl, bookmarkCurrent, pauseReading, resumeReading, skipCurrent, skipSection, summarizeRemaining]);

  const submitInput = (event: React.FormEvent) => {
    event.preventDefault();
    const value = input.trim();
    if (!value) return;
    const urls = extractUrls(value);
    if (urls.length) urls.forEach((url) => void addUrl(url));
    else addText("Pasted text", value);
    setInput("");
  };

  const removeItem = (id: string) => {
    if (currentIdRef.current === id) {
      generationRef.current += 1;
      window.speechSynthesis.cancel();
      currentIdRef.current = null;
      setCurrentId(null);
      setPaused(false);
      window.setTimeout(playNextQueued, 0);
    }
    updateItems((previous) => previous.filter((item) => item.id !== id));
  };

  const moveItem = (index: number, offset: number) => {
    updateItems((previous) => {
      const target = index + offset;
      if (target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const activeItem = items.find((item) => item.id === currentId);
  const pendingCount = items.filter((item) =>
    ["loading", "ready", "playing", "bookmarked"].includes(item.status),
  ).length;
  const nextItem = items.find((item) => item.status === "loading" || item.status === "ready");
  const completedItem = items.find((item) => item.id === completedId);

  return (
    <section className="mb-2 rounded-lg border bg-card px-3 py-2" aria-label="Read to Me queue">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          data-testid="read-to-me-toggle"
        >
          <BookOpen className="h-4 w-4" />
          Read to Me
          <span className="text-muted-foreground">({pendingCount})</span>
        </Button>
        {activeItem && <span className="min-w-0 flex-1 truncate text-sm">{activeItem.title}</span>}
        {nextItem && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">Up next: {nextItem.title}</span>}
        {!activeItem && pendingCount === 0 && <span className="flex-1 text-xs text-muted-foreground">Drop a link in chat to start listening</span>}
        {activeItem && (paused
          ? <Button size="icon" variant="ghost" aria-label="Resume reading" onClick={resumeReading}><Play /></Button>
          : <Button size="icon" variant="ghost" aria-label="Pause reading" onClick={pauseReading}><Pause /></Button>)}
        {activeItem && <Button size="icon" variant="ghost" aria-label="Skip article" onClick={skipCurrent}><SkipForward /></Button>}
        <label className="flex items-center gap-1 text-xs" title="Reading speed">
          <Volume2 className="h-4 w-4" />
          <input
            type="range"
            min="0.65"
            max="1.5"
            step="0.05"
            value={rate}
            onChange={(event) => setRate(Number(event.target.value))}
            aria-label="Reading speed"
            className="w-16"
          />
        </label>
      </div>
      {expanded && (
        <div className="mt-2 space-y-2">
          <form onSubmit={submitInput} className="flex gap-2">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Paste a URL or text to read aloud"
              aria-label="Add a link or text to the reading queue"
              rows={2}
              className="min-h-10 flex-1 resize-y rounded-md border bg-background px-3 py-2 text-sm"
            />
            <Button type="submit" size="sm" disabled={!input.trim()}>Add</Button>
          </form>
          {activeItem && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                About {Math.max(1, Math.ceil(chunksRef.current.slice(chunkIndexRef.current).join(" ").split(/\s+/).length / (220 * rate)))} min remaining
              </span>
              <Button variant="outline" size="sm" onClick={summarizeRemaining}>Summarize the rest</Button>
            </div>
          )}
          {completedItem && (
            <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
              Finished “{completedItem.title}”. Would you like a summary and key takeaways?
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void Promise.resolve(onSummarize(completedItem.title, completedItem.text.slice(0, 25_000)))
                    .catch(() => undefined);
                }}
              >
                Ask Meowstik
              </Button>
            </div>
          )}
          <ul className="max-h-40 space-y-1 overflow-y-auto" aria-label="Reading queue">
            {items.map((item, index) => (
              <li key={item.id} className="flex items-center gap-1 rounded px-2 py-1 text-sm">
                {item.status === "loading" && <LoaderCircle className="h-4 w-4 animate-spin" aria-label="Loading article" />}
                <span className="min-w-0 flex-1 truncate" title={item.title}>{item.title}</span>
                {item.status === "error" && <span className="text-xs text-destructive">{item.error}</span>}
                {item.limitedAccess && <span className="text-xs text-muted-foreground">Some content may be paywalled</span>}
                {["ready", "bookmarked"].includes(item.status) && <Button variant="ghost" size="sm" onClick={() => startItem(item)}>Play</Button>}
                {item.status === "playing" && <span className="text-xs text-primary">Reading</span>}
                {item.status === "bookmarked" && <span className="text-xs text-muted-foreground">Saved for later</span>}
                {item.status === "done" && <span className="text-xs text-muted-foreground">Finished</span>}
                <Button variant="ghost" size="icon" aria-label={`Move ${item.title} up`} disabled={index === 0} onClick={() => moveItem(index, -1)}><ChevronUp /></Button>
                <Button variant="ghost" size="icon" aria-label={`Move ${item.title} down`} disabled={index === items.length - 1} onClick={() => moveItem(index, 1)}><ChevronDown /></Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${item.title}`} onClick={() => removeItem(item.id)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
