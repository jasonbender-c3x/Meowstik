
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

import { sanitizeForSpeech, sanitizeForStyledSpeech } from "@/features/chat/streamingSpeech";
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { sanitizeTextForTTS, type VerbosityMode } from "@shared/tts";
import { playLocalFirst, requestLocalSpeech } from "@/lib/local-tts";
import { companionBus } from "@/lib/companion-bus";
import { LipSyncAnalyzer } from "@/lib/lip-sync-analyzer";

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
  skipSpeaking: () => void;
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
  playAudioBase64: (base64: string, mimeType?: string, onProgress?: (time: number, duration: number) => void) => Promise<boolean>;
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
  const lipSyncRef = useRef<LipSyncAnalyzer | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioQueueRef = useRef<AudioQueueItem[]>([]);
  const isProcessingQueueRef = useRef(false);
  // Bumped by stopSpeaking() to invalidate any in-flight queue work: workers
  // capture the generation they started in and re-check it after every
  // await, so stopped speech can never start playing late.
  const queueGenerationRef = useRef(0);
  // Aborts the pending /api/tts/generate request when speech is stopped.
  const activeFetchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    localStorage.setItem(TTS_STORAGE_KEY, String(isMuted));
  }, [isMuted]);

  useEffect(() => {
    localStorage.setItem(VERBOSITY_STORAGE_KEY, verbosityMode);
  }, [verbosityMode]);

  const getOrCreateLipSync = useCallback(() => {
    if (!lipSyncRef.current) {
      lipSyncRef.current = new LipSyncAnalyzer((metrics) => {
        companionBus.setLipSync(metrics);
      });
    }
    return lipSyncRef.current;
  }, []);

  useEffect(() => {
    return () => {
      lipSyncRef.current?.stop();
    };
  }, []);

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
    // Invalidate in-flight work first, then abort the pending TTS request.
    // isProcessingQueueRef is deliberately left alone: the running worker
    // owns it and clears/restarts it when it observes the generation change,
    // which keeps two workers from ever overlapping.
    queueGenerationRef.current += 1;
    activeFetchAbortRef.current?.abort();
    activeFetchAbortRef.current = null;
    audioQueueRef.current = [];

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
    if (progressTimerRef.current !== null) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    lipSyncRef.current?.stop();
    companionBus.clearActivity("tts", "");
    setIsSpeaking(false);
    setIsPaused(false);
    setIsUsingBrowserTTS(false);
  }, []);

  const skipSpeaking = useCallback(() => {
    // Invalidate only the active queue item; the worker will restart with
    // the remaining queue after its current await observes this generation.
    queueGenerationRef.current += 1;
    activeFetchAbortRef.current?.abort();
    activeFetchAbortRef.current = null;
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
    if (progressTimerRef.current !== null) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    lipSyncRef.current?.stop();
    companionBus.clearActivity("tts", "");
    setIsSpeaking(false);
    setIsPaused(false);
    setIsUsingBrowserTTS(false);
  }, []);

  const playAudioBase64 = useCallback(async (
    base64: string,
    mimeType?: string,
    onProgress?: (time: number, duration: number) => void,
    generation: number = queueGenerationRef.current,
  ): Promise<boolean> => {
    const isCurrent = () => generation === queueGenerationRef.current;
    try {
      const ctx = getOrCreateAudioContext();
      if (!ctx) return false;

      if (ctx.state === 'suspended') {
        await ctx.resume();
        if (!isCurrent()) return false;
      }

      const binaryStr = atob(base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      if (!isCurrent()) return false;

      if (progressTimerRef.current !== null) {
        clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }

      return new Promise<boolean>((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        const lipSync = getOrCreateLipSync();
        try {
          const analyser = lipSync.ensureAnalyser(ctx);
          source.connect(analyser);
          lipSync.startAnalyser();
        } catch {
          source.connect(ctx.destination);
          lipSync.startSynthetic();
        }
        activeSourceRef.current = source;
        companionBus.setActivity("tts", "speaking", "Speaking…");
        setIsSpeaking(true);

        source.onended = () => {
          // Only clear shared state if this source is still the active one;
          // a newer source may already have taken over.
          if (activeSourceRef.current === source) {
            activeSourceRef.current = null;
            if (progressTimerRef.current !== null) {
              clearInterval(progressTimerRef.current);
              progressTimerRef.current = null;
            }
            lipSync.stop();
            companionBus.clearActivity("tts", "");
            setIsSpeaking(false);
          }
          resolve(true);
        };

        source.start(0);
        if (onProgress) {
          const startedAt = ctx.currentTime;
          onProgress(0, audioBuffer.duration);
          progressTimerRef.current = setInterval(() => {
            onProgress(ctx.currentTime - startedAt, audioBuffer.duration);
          }, 50);
        }
      });
    } catch (err) {
      console.error("[TTS] HD Playback failed:", mimeType || "audio/mpeg", err);
      if (isCurrent()) {
        lipSyncRef.current?.stop();
        companionBus.clearActivity("tts", "");
        setIsSpeaking(false);
      }
      return false;
    }
  }, [getOrCreateAudioContext, getOrCreateLipSync]);

  // Only used when the user explicitly selected browser TTS mode. There is
  // no generated fallback audio: if HD generation/playback fails, the text
  // remains on screen and nothing is spoken.
  const speakWithBrowserTTS = useCallback(async (
    text: string,
    settings: StoredTTSSettings,
    generation: number = queueGenerationRef.current,
  ): Promise<boolean> => {
    if (!("speechSynthesis" in window)) {
      return false;
    }
    if (generation !== queueGenerationRef.current) {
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
        companionBus.setActivity("tts", "speaking", "Speaking…");
        getOrCreateLipSync().startSynthetic();
      };
      utterance.onend = () => {
        lipSyncRef.current?.stop();
        companionBus.clearActivity("tts", "");
        setIsSpeaking(false);
        setIsUsingBrowserTTS(false);
        resolve(true);
      };
      utterance.onerror = (event) => {
        console.error("[TTS] Browser fallback failed:", event.error);
        lipSyncRef.current?.stop();
        companionBus.clearActivity("tts", "");
        setIsSpeaking(false);
        setIsUsingBrowserTTS(false);
        resolve(false);
      };
      window.speechSynthesis.speak(utterance);
    });
  }, [getOrCreateLipSync]);

  const processQueue = useCallback(async () => {
    if (isProcessingQueueRef.current || audioQueueRef.current.length === 0) return;
    isProcessingQueueRef.current = true;
    const generation = queueGenerationRef.current;
    const isCurrent = () => generation === queueGenerationRef.current;
    // Read settings once for the whole queue drain, not per chunk.
    const settings = readTTSSettings();

    try {
      while (isCurrent() && audioQueueRef.current.length > 0) {
        const item = audioQueueRef.current.shift()!;

        if (item.type === 'text') {
          if (!settings.voiceEnabled) continue;

          if (settings.ttsMode === "api") {
            const abortController = new AbortController();
            activeFetchAbortRef.current = abortController;
            try {
              const response = await fetch("/api/tts/generate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                signal: abortController.signal,
                body: JSON.stringify({
                  text: item.content,
                  voice: settings.ttsVoice,
                }),
              });
              if (!isCurrent()) break;
              const data = await response.json();
              if (!isCurrent()) break;
              if (!response.ok || !data.audioBase64) {
                throw new Error(data.error || "API speech generation failed");
              }
              const played = await playAudioBase64(
                data.audioBase64,
                data.mimeType || "audio/mpeg",
                undefined,
                generation,
              );
              if (!isCurrent()) break;
              if (!played) {
                // No fallback audio is generated; the text stays on screen.
                console.error("[TTS] API speech audio could not be played; not generating fallback audio");
              }
            } catch (error) {
              if (!isCurrent()) break;
              if (abortController.signal.aborted) continue;
              console.error("[TTS] API playback failed; not generating fallback audio:", error);
            } finally {
              if (activeFetchAbortRef.current === abortController) {
                activeFetchAbortRef.current = null;
              }
            }
          } else {
            const abortController = new AbortController();
            activeFetchAbortRef.current = abortController;
            try {
              const plainLocalText = sanitizeForSpeech(item.content);
              if (!plainLocalText) continue;
              const localAudio = await requestLocalSpeech(plainLocalText, abortController.signal);
              if (!isCurrent() || abortController.signal.aborted) break;
              await playLocalFirst(
                localAudio,
                (audio) => playAudioBase64(audio.audioBase64, audio.mimeType, undefined, generation),
                async () => {
                  if (!isCurrent()) return;
                  const browserPlayed = await speakWithBrowserTTS(plainLocalText, settings, generation);
                  if (!browserPlayed && isCurrent()) {
                    console.error("[TTS] Browser playback is unavailable");
                  }
                },
              );
              if (!isCurrent()) break;
            } finally {
              if (activeFetchAbortRef.current === abortController) {
                activeFetchAbortRef.current = null;
              }
            }
          }
        } else {
          await playAudioBase64(item.content, item.mimeType, undefined, generation);
          if (!isCurrent()) break;
        }
      }
    } finally {
      isProcessingQueueRef.current = false;
      if (audioQueueRef.current.length > 0) {
        // New speech was enqueued while this (now stale) worker was winding
        // down; hand the queue to a fresh worker in the current generation.
        void processQueue();
      } else if (isCurrent()) {
        setIsSpeaking(false);
      }
    }
  }, [playAudioBase64, speakWithBrowserTTS]);

  const enqueueSpeech = useCallback((text: string) => {
    const settings = readTTSSettings();
    if (isMuted || verbosityMode === "mute" || !settings.voiceEnabled) return;
    const styledText = sanitizeForStyledSpeech(text);
    if (!styledText) return;

    audioQueueRef.current.push({ type: 'text', content: styledText });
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
    lipSyncRef.current?.stop();
    companionBus.clearActivity("tts", "Paused");
    setIsPaused(true);
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (audioContextRef.current) audioContextRef.current.resume();
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    if (activeSourceRef.current) {
      companionBus.setActivity("tts", "speaking", "Speaking…");
      getOrCreateLipSync().startAnalyser();
    } else if (window.speechSynthesis.speaking) {
      companionBus.setActivity("tts", "speaking", "Speaking…");
      getOrCreateLipSync().startSynthetic();
    }
    setIsPaused(false);
  }, [getOrCreateLipSync]);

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
      speak, enqueueSpeech, enqueueAudio, pauseSpeaking, resumeSpeaking, skipSpeaking,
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
