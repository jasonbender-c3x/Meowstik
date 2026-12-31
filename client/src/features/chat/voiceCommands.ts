import { useEffect, useRef } from "react";

export type VoiceCommand =
  | "stop"
  | "pause"
  | "resume"
  | "skip"
  | "back"
  | "summarize"
  | "explain";

export interface VoiceTriggerMonitor {
  start(onTranscript: (transcript: string) => void): void;
  stop(): void;
}

export type VoiceTriggerMonitorFactory = () => VoiceTriggerMonitor | null;

export function hasVoiceWakePhrase(transcript: string): boolean {
  return /^\s*hey meowst(?:ik|ic)\b/i.test(transcript);
}

export function classifyVoiceCommand(transcript: string): VoiceCommand | null {
  const normalized = transcript
    .toLowerCase()
    .trim()
    .replace(/[.,!?;:]+$/g, "")
    .replace(/^hey meowst(?:ik|ic)[,\s]+/, "")
    .replace(/^please\s+/, "")
    .replace(/\s+/g, " ");

  const commands: Record<string, VoiceCommand> = {
    stop: "stop",
    "stop speaking": "stop",
    pause: "pause",
    "pause speaking": "pause",
    resume: "resume",
    continue: "resume",
    skip: "skip",
    "skip this": "skip",
    next: "skip",
    "next paragraph": "skip",
    back: "back",
    "go back": "back",
    summarize: "summarize",
    summary: "summarize",
    "summarize that": "summarize",
    explain: "explain",
    "explain that": "explain",
    "explain in more detail": "explain",
  };

  return commands[normalized] ?? null;
}

export function createBrowserVoiceTriggerMonitor(): VoiceTriggerMonitor | null {
  if (typeof window === "undefined") return null;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return null;

  const recognition = new SpeechRecognition();
  let stopped = false;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let restartDelay = 250;
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = false;
  let onTranscriptRef: ((transcript: string) => void) | null = null;
  recognition.onresult = (event: any) => {
    for (let index = event.resultIndex; index < event.results.length; index++) {
      if (event.results[index].isFinal) {
        restartDelay = 250;
        onTranscriptRef?.(event.results[index][0].transcript);
      }
    }
  };

  recognition.onend = () => {
    if (!stopped) {
      if (restartTimer) clearTimeout(restartTimer);
      const delay = restartDelay;
      restartDelay = Math.min(restartDelay * 2, 5000);
      restartTimer = setTimeout(() => {
        try {
          recognition.start();
        } catch {
          // The browser may still be shutting down the previous recognition session.
        }
      }, delay);
    }
  };

  return {
    start(onTranscript) {
      stopped = false;
      onTranscriptRef = onTranscript;
      try {
        recognition.start();
      } catch {
        // A duplicate start is harmless; onend will restart when appropriate.
      }
    },
    stop() {
      stopped = true;
      onTranscriptRef = null;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = null;
      try {
        recognition.abort();
      } catch {
        // Ignore browser shutdown errors.
      }
    },
  };
}

export function useVoiceCommandMonitor(
  enabled: boolean,
  onTranscript: (transcript: string) => void,
  createMonitor: VoiceTriggerMonitorFactory = createBrowserVoiceTriggerMonitor,
) {
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  useEffect(() => {
    if (!enabled) return;
    const monitor = createMonitor();
    if (!monitor) return;
    monitor.start(transcript => onTranscriptRef.current(transcript));
    return () => monitor.stop();
  }, [enabled, createMonitor]);
}
