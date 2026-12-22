
/**
 * ╔══════════════════════════════════════════════════════════════════════════════╗
 * ║                     TTS-CONTEXT.TSX - TEXT-TO-SPEECH CONTEXT                  ║
 * ║                                                                               ║
 * ║  Provides app-wide text-to-speech functionality with:                         ║
 * ║    - Verbosity mode (mute/quiet/verbose/experimental)                         ║
 * ║    - Speak function using Google Gemini TTS                                   ║
 * ║    - Persistent verbosity preference in localStorage                          ║
 * ╚══════════════════════════════════════════════════════════════════════════════╝
 */

import { sanitizeForSpeech } from "@/features/chat/streamingSpeech";
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { sanitizeTextForTTS, type VerbosityMode } from "@shared/tts";
// Re-exported so existing imports from this module keep working.
// VerbosityMode is defined once, in shared/tts.ts.
export type { VerbosityMode };

/**
 * Verbosity Modes:
 * - mute: Silent - no speech or chat output except critical alerts
 * - low: Concise responses - both text and speech kept brief, only essential information
 * - normal: Verbose responses - comprehensive text and speech, detailed explanations (default)
 * - experimental: Dual-voice discussion - model generates two-voice dialogue until user interrupts
 *
 * The behavior of each mode is defined by prompts/verbosity/<mode>.md and
 * loaded into the system prompt by the PromptComposer. This context only
 * tracks the user's current setting and applies it to browser speech.
 */

interface TTSContextValue {
  verbosityMode: VerbosityMode;
  setVerbosityMode: (mode: VerbosityMode) => void;
  isMuted: boolean;
  setIsMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  speak: (text: string) => Promise<void>;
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
  playAudioBase64: (base64: string, mimeType?: string, onProgress?: (time: number, duration: number) => void) => Promise<boolean>;
}

const TTSContext = createContext<TTSContextValue | undefined>(undefined);

const TTS_STORAGE_KEY = "meowstic-tts-muted";
const VERBOSITY_STORAGE_KEY = "meowstik-verbosity-mode";
// Time to wait after AudioContext.resume() before rechecking state; some browsers
// complete the state transition asynchronously on the next microtask/tick.
const AUDIO_CONTEXT_RESUME_DELAY_MS = 50;

export function TTSProvider({ children }: { children: ReactNode }) {
  const [verbosityMode, setVerbosityModeState] = useState<VerbosityMode>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(VERBOSITY_STORAGE_KEY);
      // Map old values to new ones for backwards compatibility
      if (saved === "quiet") return "low";
      if (saved === "verbose") return "normal";
      if (saved === "high") return "normal";
      if (saved === "demo-hd") return "normal";
      if (saved === "podcast") return "experimental";
      if (saved && ["mute", "low", "normal", "experimental"].includes(saved)) {
        return saved as VerbosityMode;
      }
    }
    return "normal"; // Default: verbose text and speech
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
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const playbackIdRef = useRef(0);
  
  const isSupported = true;

  const getOrCreateAudioContext = useCallback(() => {
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      return audioContextRef.current;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    audioContextRef.current = ctx;
    console.log("[TTS] AudioContext created, state:", ctx.state);
    return ctx;
  }, []);

  const unlockAudio = useCallback(async () => {
    try {
      const ctx = getOrCreateAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start();
        console.log("[TTS] AudioContext resumed, state:", ctx.state);
      }
      
      setIsAudioUnlocked(true);
      console.log("[TTS] Audio unlocked successfully");
    } catch (err) {
      console.warn("[TTS] Failed to unlock audio:", err);
    }
  }, [getOrCreateAudioContext]);

  const playAudioBase64 = useCallback(async (base64: string, mimeType?: string, onProgress?: (time: number, duration: number) => void): Promise<boolean> => {
    const playbackId = ++playbackIdRef.current;
    try {
      const ctx = getOrCreateAudioContext();
      if (!ctx) {
        console.warn("[TTS] No AudioContext available");
        return false;
      }
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
          // Some browsers complete resume() asynchronously; wait one tick
          // to allow the state transition to propagate before checking.
          await new Promise<void>(resolve => setTimeout(resolve, AUDIO_CONTEXT_RESUME_DELAY_MS));
        } catch {}
      }
      if (ctx.state !== 'running') {
        console.warn("[TTS] AudioContext not running after resume, state:", ctx.state);
        return false;
      }
      
      const binaryStr = atob(base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      
      let audioBuffer: AudioBuffer;
      try {
        audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      } catch (decodeErr) {
        console.error("[TTS] Failed to decode audio data:", decodeErr);
        return false;
      }
      if (playbackId !== playbackIdRef.current) return false;
      
      if (activeSourceRef.current) {
        try { activeSourceRef.current.stop(); } catch {}
        activeSourceRef.current = null;
      }
      if (progressTimerRef.current !== null) {
        clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }
      
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      activeSourceRef.current = source;
      
      setIsSpeaking(true);
      
      return new Promise<boolean>((resolve) => {
        source.onended = () => {
          console.log("[TTS] AudioContext playback ended");
          if (activeSourceRef.current === source) {
            activeSourceRef.current = null;
            if (progressTimerRef.current !== null) clearInterval(progressTimerRef.current);
            progressTimerRef.current = null;
            setIsSpeaking(false);
          }
          resolve(true);
        };
        
        try {
          source.start(0);
          if (onProgress) {
            const startedAt = ctx.currentTime;
            onProgress(0, audioBuffer.duration);
            progressTimerRef.current = setInterval(() => {
              onProgress(ctx.currentTime - startedAt, audioBuffer.duration);
            }, 50);
          }
          console.log("[TTS] AudioContext playback started, duration:", audioBuffer.duration.toFixed(1) + "s");
        } catch (startErr) {
          console.error("[TTS] Failed to start audio source:", startErr);
          activeSourceRef.current = null;
          setIsSpeaking(false);
          resolve(false);
        }
      });
    } catch (err) {
      console.error("[TTS] AudioContext playback failed:", err);
      return false;
    }
  }, [getOrCreateAudioContext]);

  const playTestTone = useCallback(async (): Promise<boolean> => {
    try {
      await unlockAudio();
      
      const ctx = getOrCreateAudioContext();
      if (!ctx) {
        console.warn("[TTS] AudioContext not supported");
        return false;
      }
      
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      oscillator.frequency.value = 440;
      gainNode.gain.value = 0.3;
      
      oscillator.start();
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      oscillator.stop(ctx.currentTime + 0.3);
      
      console.log("[TTS] Test tone played successfully");
      return true;
    } catch (err) {
      console.error("[TTS] Failed to play test tone:", err);
      return false;
    }
  }, [unlockAudio, getOrCreateAudioContext]);

  useEffect(() => {
    localStorage.setItem(TTS_STORAGE_KEY, String(isMuted));
  }, [isMuted]);

  useEffect(() => {
    localStorage.setItem(VERBOSITY_STORAGE_KEY, verbosityMode);
  }, [verbosityMode]);

  // On mount: sync mute state with verbosity mode to clear any stale legacy mute flags
  useEffect(() => {
    if (verbosityMode !== "mute" && isMuted) {
      // User previously had mute enabled, but now using a non-mute mode
      // Clear the mute flag so audio can play
      setIsMutedState(false);
    } else if (verbosityMode === "mute" && !isMuted) {
      // Mute mode should always be muted
      setIsMutedState(true);
    }
  }, []); // Only run on mount

  // Register an external HD audio element so stopSpeaking can halt it
  const registerHDAudio = useCallback((audio: HTMLAudioElement | null) => {
    // Stop any previous audio first
    if (audioRef.current && audioRef.current !== audio) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    audioRef.current = audio;
    if (audio) {
      setIsSpeaking(true);
      setIsPaused(false);
    } else {
      // Clear speaking state when audio is unregistered (ended/error)
      setIsSpeaking(false);
    }
  }, []);

  const queuedUtterancesRef = useRef(0);

  const pauseSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPaused(true);
      setIsSpeaking(false);
      return;
    }
    if ("speechSynthesis" in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      setIsSpeaking(false);
    }
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (audioRef.current) {
      void audioRef.current.play().then(() => {
        setIsPaused(false);
        setIsSpeaking(true);
      }).catch(() => {
        setIsPaused(false);
      });
      return;
    }
    if ("speechSynthesis" in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
      setIsSpeaking(true);
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    playbackIdRef.current++;
    queuedUtterancesRef.current = 0;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (activeSourceRef.current) {
      try { activeSourceRef.current.stop(); } catch {}
      activeSourceRef.current = null;
    }
    if (progressTimerRef.current !== null) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setIsPaused(false);
    setIsUsingBrowserTTS(false);
  }, []);

  const setVerbosityMode = useCallback((mode: VerbosityMode) => {
    setVerbosityModeState(mode);
    
    // Sync mute state with verbosity mode:
    // - Mute mode = muted (no audio)
    // - All other modes = unmuted (audio allowed based on mode rules)
    if (mode === "mute") {
      setIsMutedState(true);
      stopSpeaking();
      setIsPaused(false);
    } else {
      // Clear the legacy mute flag for non-mute modes
      setIsMutedState(false);
    }
  }, [stopSpeaking]);

  // Helper: Should HD audio from "say" tool be played?
  // Play in all modes except mute
  const shouldPlayHDAudio = useCallback(() => {
    return !isMuted && verbosityMode !== "mute";
  }, [isMuted, verbosityMode]);

  // Helper: Should browser TTS speak the chat response?
  const shouldPlayBrowserTTS = useCallback(() => {
    return !isMuted && verbosityMode !== "mute";
  }, [isMuted, verbosityMode]);

  const setIsMuted = useCallback((muted: boolean) => {
    setIsMutedState(muted);
    if (muted) {
      stopSpeaking();
    }
  }, [stopSpeaking]);

  const toggleMuted = useCallback(() => {
    setIsMuted(!isMuted);
  }, [isMuted, setIsMuted]);

  const speakWithBrowserTTS = useCallback((cleanText: string) => {
    if (!("speechSynthesis" in window)) {
      setIsSpeaking(false);
      setIsUsingBrowserTTS(false);
      return;
    }
    
    setIsUsingBrowserTTS(true);
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.1;
    utterance.pitch = 1;
    utterance.volume = 1;
    utterance.lang = "en-US";
    
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => {
      setIsSpeaking(false);
      setIsUsingBrowserTTS(false);
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      setIsUsingBrowserTTS(false);
    };
    
    window.speechSynthesis.speak(utterance);
  }, []);

  const speak = useCallback(async (text: string) => {
    console.log("[TTS Context] speak() called, isMuted:", isMuted, "verbosityMode:", verbosityMode);
    if (isMuted) {
      console.log("[TTS Context] Skipping - muted");
      return;
    }
    
    stopSpeaking();

    // Browser speech speaks the already-clean display text. Use the shared
    // sanitizer (same one the server uses) so formatting, code and leftover
    // tags never reach the voice. Style tags are irrelevant here:
    // speechSynthesis has no style parameter, and the server-side chain
    // already parsed and applied the style before this text was produced.
    const cleanText = sanitizeTextForTTS(text, verbosityMode);
    
    if (!cleanText) {
      console.log("[TTS Context] No text to speak after cleaning");
      return;
    }
    
    console.log("[TTS Context] Speaking:", cleanText.substring(0, 50) + "...");
    speakWithBrowserTTS(cleanText);
  }, [isMuted, verbosityMode, stopSpeaking, speakWithBrowserTTS]);

  const enqueueSpeech = useCallback((text: string) => {
    if (isMuted || verbosityMode === "mute" || !("speechSynthesis" in window)) return;
    const cleanText = sanitizeForSpeech(text);
    if (!cleanText) return;

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.1;
    utterance.pitch = 1;
    utterance.volume = 1;
    utterance.lang = "en-US";

    const finish = () => {
      queuedUtterancesRef.current = Math.max(0, queuedUtterancesRef.current - 1);
      if (queuedUtterancesRef.current === 0) {
        setIsSpeaking(false);
        setIsUsingBrowserTTS(false);
      }
    };
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = finish;
    utterance.onerror = finish;

    queuedUtterancesRef.current += 1;
    setIsUsingBrowserTTS(true);
    window.speechSynthesis.speak(utterance);
  }, [isMuted, verbosityMode]);

  return (
    <TTSContext.Provider
      value={{
        verbosityMode,
        setVerbosityMode,
        isMuted,
        setIsMuted,
        toggleMuted,
        speak,
        enqueueSpeech,
        pauseSpeaking,
        resumeSpeaking,
        stopSpeaking,
        isSpeaking,
        isPaused,
        isSupported,
        isUsingBrowserTTS,
        shouldPlayHDAudio,
        shouldPlayBrowserTTS,
        unlockAudio,
        isAudioUnlocked,
        playTestTone,
        registerHDAudio,
        playAudioBase64
      }}
    >
      {children}
    </TTSContext.Provider>
  );
}

export function useTTS() {
  const context = useContext(TTSContext);
  if (context === undefined) {
    throw new Error("useTTS must be used within a TTSProvider");
  }
  return context;
}

