
/**
 * ╔══════════════════════════════════════════════════════════════════════════════╗
 * ║                     TTS-CONTEXT.TSX - TEXT-TO-SPEECH CONTEXT                  ║
 * ║                                                                               ║
 * ║  Provides app-wide text-to-speech functionality with:                         ║
 * ║    - Verbosity mode (mute/quiet/verbose/experimental)                         ║
 * ║    - Unified Audio Queue for both Streamed Text and HD Voice                  ║
 * ║    - Persistent verbosity preference in localStorage                          ║
 * ╚══════════════════════════════════════════════════════════════════════════════╝
 */

import { sanitizeForSpeech } from "@/features/chat/streamingSpeech";
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { sanitizeTextForTTS, type VerbosityMode } from "@shared/tts";

export type { VerbosityMode };

interface AudioQueueItem {
  type: 'text' | 'audio';
  content: string; // text string or base64 audio
  mimeType?: string;
}

interface StoredTTSSettings {
  voiceEnabled: boolean;
  ttsMode: "api" | "browser";
  ttsVoice: string;
  ttsSpeed: number;
  ttsPitch: number;
}

interface TTSContextValue {
  verbosityMode: VerbosityMode;
  setVerbosityMode: (mode: VerbosityMode) => void;
  isMuted: boolean;
  setIsMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  speak: (text: string) => Promise<void>;
  enqueueAudio: (base64: string, mimeType?: string) => void;
  enqueueSpeech: (text: string) => void;
  pauseSpeaking: () => void;
  resumeSpeaking: () => void;
  stopSpeaking: () => void;
  isSpeaking: boolean;
  isPaused: boolean;
  isSupported: boolean;
  isUsingBrowserTTS: boolean;
  shouldPlayHDAudio: () => boolean;
  shouldPlayBrowserTTS: () => boolean;
  unlockAudio: () => Promise<void>;
  isAudioUnlocked: boolean;
  playTestTone: () => Promise<boolean>;
  registerHDAudio: (audio: HTMLAudioElement | null) => void;
  playAudioBase64: (base64: string, mimeType?: string) => Promise<boolean>;
}

const TTSContext = createContext<TTSContextValue | undefined>(undefined);

const TTS_STORAGE_KEY = "meowstic-tts-muted";
const VERBOSITY_STORAGE_KEY = "meowstik-verbosity-mode";
const SETTINGS_STORAGE_KEY = "meowstic-settings";

function readTTSSettings(): StoredTTSSettings {
  const defaults: StoredTTSSettings = {
    voiceEnabled: true,
    ttsMode: "api",
    ttsVoice: "Kore",
    ttsSpeed: 1,
    ttsPitch: 1,
  };

  if (typeof window === "undefined") return defaults;

  try {
    const stored = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!stored) return defaults;
    const settings = JSON.parse(stored);
    return {
      voiceEnabled: settings.voiceEnabled !== false,
      ttsMode: settings.ttsMode === "browser" ? "browser" : "api",
      ttsVoice: typeof settings.ttsVoice === "string" && settings.ttsVoice
        ? settings.ttsVoice
        : defaults.ttsVoice,
      ttsSpeed: typeof settings.ttsSpeed === "number" ? settings.ttsSpeed : defaults.ttsSpeed,
      ttsPitch: typeof settings.ttsPitch === "number" ? settings.ttsPitch : defaults.ttsPitch,
    };
  } catch (error) {
    console.warn("[TTS] Failed to read speech settings:", error);
    return defaults;
  }
}

export function TTSProvider({ children }: { children: ReactNode }) {
  const [verbosityMode, setVerbosityModeState] = useState<VerbosityMode>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(VERBOSITY_STORAGE_KEY);
      if (saved && ["mute", "low", "normal", "experimental"].includes(saved)) {
        return saved as VerbosityMode;
      }
    }
    return "normal";
  });

  const [isMuted, setIsMutedState] = useState(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(TTS_STORAGE_KEY);
      return saved === "true";
    }
    return false;
  });

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isUsingBrowserTTS, setIsUsingBrowserTTS] = useState(false);
  const [isAudioUnlocked, setIsAudioUnlocked] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioQueueRef = useRef<AudioQueueItem[]>([]);
  const isProcessingQueueRef = useRef(false);

  useEffect(() => {
    localStorage.setItem(TTS_STORAGE_KEY, String(isMuted));
  }, [isMuted]);

  useEffect(() => {
    localStorage.setItem(VERBOSITY_STORAGE_KEY, verbosityMode);
  }, [verbosityMode]);

  const getOrCreateAudioContext = useCallback(() => {
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      return audioContextRef.current;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    audioContextRef.current = ctx;
    return ctx;
  }, []);

  const stopSpeaking = useCallback(() => {
    audioQueueRef.current = [];
    isProcessingQueueRef.current = false;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
      } catch (error) {
        console.debug("[TTS] Active audio source was already stopped:", error);
      }
      activeSourceRef.current = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setIsPaused(false);
    setIsUsingBrowserTTS(false);
  }, []);

  const playAudioBase64 = useCallback(async (base64: string, mimeType?: string): Promise<boolean> => {
    try {
      const ctx = getOrCreateAudioContext();
      if (!ctx) return false;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const binaryStr = atob(base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));

      return new Promise<boolean>((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);
        activeSourceRef.current = source;
        setIsSpeaking(true);

        source.onended = () => {
          activeSourceRef.current = null;
          setIsSpeaking(false);
          resolve(true);
        };

        source.start(0);
      });
    } catch (err) {
      console.error("[TTS] HD Playback failed:", mimeType || "audio/mpeg", err);
      setIsSpeaking(false);
      return false;
    }
  }, [getOrCreateAudioContext]);

  const speakWithBrowserTTS = useCallback(async (
    text: string,
    settings: StoredTTSSettings,
  ): Promise<boolean> => {
    if (!("speechSynthesis" in window)) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = settings.ttsSpeed;
      utterance.pitch = settings.ttsPitch;
      utterance.lang = "en-US";
      utterance.onstart = () => {
        setIsSpeaking(true);
        setIsUsingBrowserTTS(true);
      };
      utterance.onend = () => {
        setIsSpeaking(false);
        setIsUsingBrowserTTS(false);
        resolve(true);
      };
      utterance.onerror = (event) => {
        console.error("[TTS] Browser fallback failed:", event.error);
        setIsSpeaking(false);
        setIsUsingBrowserTTS(false);
        resolve(false);
      };
      window.speechSynthesis.speak(utterance);
    });
  }, []);

  const processQueue = useCallback(async () => {
    if (isProcessingQueueRef.current || audioQueueRef.current.length === 0) return;
    isProcessingQueueRef.current = true;

    while (audioQueueRef.current.length > 0) {
      const item = audioQueueRef.current.shift()!;

      if (item.type === 'text') {
        const settings = readTTSSettings();
        if (!settings.voiceEnabled) continue;

        if (settings.ttsMode === "api") {
          try {
            const response = await fetch("/api/tts/generate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                text: item.content,
                voice: settings.ttsVoice,
              }),
            });
            const data = await response.json();
            if (!response.ok || !data.audioBase64) {
              throw new Error(data.error || "API speech generation failed");
            }
            const played = await playAudioBase64(data.audioBase64, data.mimeType || "audio/mpeg");
            if (!played) throw new Error("API speech audio could not be played");
          } catch (error) {
            console.error("[TTS] API playback failed:", error);
            const browserPlayed = await speakWithBrowserTTS(item.content, settings);
            if (!browserPlayed) {
              console.error("[TTS] API and browser playback both failed");
            }
          }
        } else {
          const browserPlayed = await speakWithBrowserTTS(item.content, settings);
          if (!browserPlayed) {
            console.error("[TTS] Browser playback is unavailable");
          }
        }
      } else {
        await playAudioBase64(item.content, item.mimeType);
      }
    }

    isProcessingQueueRef.current = false;
    setIsSpeaking(false);
  }, [playAudioBase64, speakWithBrowserTTS]);

  const enqueueSpeech = useCallback((text: string) => {
    const settings = readTTSSettings();
    if (isMuted || verbosityMode === "mute" || !settings.voiceEnabled) return;
    const cleanText = sanitizeForSpeech(text);
    if (!cleanText) return;

    audioQueueRef.current.push({ type: 'text', content: cleanText });
    processQueue();
  }, [isMuted, verbosityMode, processQueue]);

  const enqueueAudio = useCallback((base64: string, mimeType?: string) => {
    if (isMuted || verbosityMode === "mute" || !readTTSSettings().voiceEnabled) return;
    audioQueueRef.current.push({ type: 'audio', content: base64, mimeType });
    processQueue();
  }, [isMuted, verbosityMode, processQueue]);

  const speak = useCallback(async (text: string) => {
    if (isMuted || verbosityMode === "mute" || !readTTSSettings().voiceEnabled) return;
    stopSpeaking();
    const cleanText = sanitizeTextForTTS(text, verbosityMode);
    if (!cleanText) return;
    enqueueSpeech(cleanText);
  }, [isMuted, verbosityMode, stopSpeaking, enqueueSpeech]);

  const shouldPlayHDAudio = useCallback(
    () => !isMuted && verbosityMode !== "mute" && readTTSSettings().voiceEnabled,
    [isMuted, verbosityMode],
  );
  const shouldPlayBrowserTTS = useCallback(
    () => !isMuted && verbosityMode !== "mute" && readTTSSettings().voiceEnabled,
    [isMuted, verbosityMode],
  );

  const unlockAudio = useCallback(async () => {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume();
    }
    setIsAudioUnlocked(true);
  }, [getOrCreateAudioContext]);

  const registerHDAudio = useCallback((audio: HTMLAudioElement | null) => {
    if (audioRef.current && audioRef.current !== audio) {
      audioRef.current.pause();
    }
    audioRef.current = audio;
  }, []);

  const pauseSpeaking = useCallback(() => {
    if (audioContextRef.current) audioContextRef.current.suspend();
    if (window.speechSynthesis.speaking) window.speechSynthesis.pause();
    setIsPaused(true);
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (audioContextRef.current) audioContextRef.current.resume();
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    setIsPaused(false);
  }, []);

  const setVerbosityMode = useCallback((mode: VerbosityMode) => {
    setVerbosityModeState(mode);
    if (mode === "mute") {
      setIsMutedState(true);
      stopSpeaking();
    } else {
      setIsMutedState(false);
    }
  }, [stopSpeaking]);

  const toggleMuted = useCallback(() => {
    setIsMutedState(!isMuted);
    if (!isMuted) stopSpeaking();
  }, [isMuted, stopSpeaking]);

  const playTestTone = useCallback(async () => {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
    return true;
  }, [getOrCreateAudioContext]);

  return (
    <TTSContext.Provider value={{
      verbosityMode, setVerbosityMode, isMuted, setIsMuted: setIsMutedState, toggleMuted,
      speak, enqueueSpeech, enqueueAudio, pauseSpeaking, resumeSpeaking,
      stopSpeaking, isSpeaking, isPaused, isSupported: true, isUsingBrowserTTS,
      shouldPlayHDAudio, shouldPlayBrowserTTS, unlockAudio, isAudioUnlocked,
      playTestTone, registerHDAudio, playAudioBase64,
    }}>
      {children}
    </TTSContext.Provider>
  );
}

export function useTTS() {
  const context = useContext(TTSContext);
  if (context === undefined) throw new Error("useTTS must be used within a TTSProvider");
  return context;
}
