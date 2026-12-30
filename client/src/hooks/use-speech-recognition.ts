
/**
 * Web Speech API Hook for Streaming Speech-to-Text
 *
 * Provides real-time speech recognition with interim results for
 * cognitive endpointing and natural conversation flow.
 */

import { useRef, useCallback, useEffect, useState } from 'react';

interface SpeechRecognitionConfig {
  /** Language for recognition (e.g., 'en-US') */
  language?: string;
  /** Whether to return interim results */
  interimResults?: boolean;
  /** Whether to keep listening after each result */
  continuous?: boolean;
  /** Maximum number of alternatives per result */
  maxAlternatives?: number;
  /** Use backend Gemini transcription when browser recognition is unavailable. */
  cloudFallback?: boolean;
}

interface SpeechRecognitionResult {
  /** Whether this is a final (vs interim) result */
  isFinal: boolean;
  /** The recognized text */
  transcript: string;
  /** Confidence score (0-1) */
  confidence: number;
}

interface UseSpeechRecognitionReturn {
  /** Whether recognition is currently active */
  isListening: boolean;
  /** Current interim or final transcript */
  transcript: string;
  /** Whether the last result was final */
  isFinal: boolean;
  /** Start listening */
  start: () => void;
  /** Stop listening */
  stop: () => void;
  /** Whether the browser supports speech recognition */
  isSupported: boolean;
  /** Any error that occurred */
  error: string | null;
}

// Type definitions for Web Speech API
declare global {
  interface Window {
    webkitSpeechRecognition: any;
    SpeechRecognition: any;
  }
}

export function useSpeechRecognition(
  onResult?: (result: SpeechRecognitionResult) => void,
  onEnd?: () => void,
  config: SpeechRecognitionConfig = {}
): UseSpeechRecognitionReturn {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isFinal, setIsFinal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const isManualStopRef = useRef(false);
  const cloudRecordingRef = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    chunks: Blob[];
  } | null>(null);

  // Check browser support
  const SpeechRecognition =
    typeof window !== 'undefined' &&
    (window.SpeechRecognition || window.webkitSpeechRecognition);

  const isSupported = !!SpeechRecognition;

  const transcribeCloudRecording = useCallback(async (chunks: Blob[]) => {
    const mimeType = chunks[0]?.type || "audio/webm";
    const blob = new Blob(chunks, { type: mimeType });
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    bytes.forEach(byte => { binary += String.fromCharCode(byte); });

    const response = await fetch("/api/speech/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: btoa(binary),
        mimeType,
        language: config.language || "en-US",
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.transcript) {
      throw new Error(data.error || "Cloud speech transcription failed");
    }

    const result: SpeechRecognitionResult = {
      isFinal: true,
      transcript: data.transcript.trim(),
      confidence: typeof data.confidence === "number" ? data.confidence : 0,
    };
    setTranscript(result.transcript);
    setIsFinal(true);
    onResult?.(result);
  }, [config.language, onResult]);

  const startCloudRecording = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Cloud speech fallback is not supported in this browser");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"]
        .find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];

      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        cloudRecordingRef.current = null;
        try {
          await transcribeCloudRecording(chunks);
          onEnd?.();
        } catch (transcriptionError) {
          console.error("[SpeechRecognition] Cloud transcription failed:", transcriptionError);
          setError(transcriptionError instanceof Error ? transcriptionError.message : "Cloud transcription failed");
          onEnd?.();
        } finally {
          setIsListening(false);
        }
      };

      cloudRecordingRef.current = { recorder, stream, chunks };
      isManualStopRef.current = false;
      setError(null);
      setTranscript("");
      setIsFinal(false);
      setIsListening(true);
      recorder.start();
    } catch (startError) {
      console.error("[SpeechRecognition] Failed to start cloud fallback:", startError);
      setError("Failed to start cloud speech recognition");
      setIsListening(false);
    }
  }, [onEnd, transcribeCloudRecording]);

  const start = useCallback(() => {
    if (!isSupported) {
      if (config.cloudFallback !== false) {
        void startCloudRecording();
      } else {
        setError('Speech recognition not supported in this browser');
      }
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore errors when stopping
      }
    }

    const recognition = new SpeechRecognition();

    recognition.lang = config.language || 'en-US';
    recognition.interimResults = config.interimResults ?? true;
    recognition.continuous = config.continuous ?? true;
    recognition.maxAlternatives = config.maxAlternatives || 1;

    recognition.onstart = () => {
      console.log('[SpeechRecognition] Started');
      setIsListening(true);
      setError(null);
      isManualStopRef.current = false;
    };

    recognition.onresult = (event: any) => {
      const results = event.results;
      const lastResult = results[results.length - 1];
      const alternative = lastResult[0];

      const result: SpeechRecognitionResult = {
        isFinal: lastResult.isFinal,
        transcript: alternative.transcript,
        confidence: alternative.confidence || 0,
      };

      setTranscript(result.transcript);
      setIsFinal(result.isFinal);

      onResult?.(result);
    };

    recognition.onerror = (event: any) => {
      console.error('[SpeechRecognition] Error:', event.error);

      // Ignore timeout-style errors; mic simply shuts off gracefully
      if (!['no-speech', 'network', 'aborted'].includes(event.error)) {
        setError(`Speech recognition error: ${event.error}`);
      }

      if (event.error === "network" && config.cloudFallback !== false) {
        isManualStopRef.current = true;
        try {
          recognition.stop();
        } catch {
          // The recognition instance may already have ended.
        }
        void startCloudRecording();
        return;
      }

      // Stop on certain error types
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(event.error)) {
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      console.log('[SpeechRecognition] Ended');
      setIsListening(false);

      // Restart automatically if not manually stopped and continuous mode
      if (!isManualStopRef.current && config.continuous) {
        try {
          recognition.start();
        } catch {
          console.error('[SpeechRecognition] Failed to restart');
        }
      } else {
        onEnd?.();
      }
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch {
      console.error('[SpeechRecognition] Failed to start');
      setError('Failed to start speech recognition');
    }
// eslint-disable-next-line react-hooks/exhaustive-deps -- dependency is intentionally stable for this lifecycle effect
  }, [isSupported, config, onResult, onEnd, startCloudRecording]);

  const stop = useCallback(() => {
    const cloudRecording = cloudRecordingRef.current;
    if (cloudRecording) {
      isManualStopRef.current = true;
      if (cloudRecording.recorder.state === "recording") cloudRecording.recorder.stop();
      return;
    }

    if (recognitionRef.current) {
      isManualStopRef.current = true;
      try {
        recognitionRef.current.stop();
      } catch {
        console.error('[SpeechRecognition] Failed to stop');
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setTranscript('');
    setIsFinal(false);
  }, []);

  useEffect(() => {
    return () => {
      const cloudRecording = cloudRecordingRef.current;
      if (cloudRecording) {
        cloudRecording.recorder.onstop = null;
        if (cloudRecording.recorder.state === "recording") cloudRecording.recorder.stop();
        cloudRecording.stream.getTracks().forEach(track => track.stop());
      }
      if (recognitionRef.current) {
        isManualStopRef.current = true;
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  return {
    isListening,
    transcript,
    isFinal,
    start,
    stop,
    isSupported,
    error,
  };
}



