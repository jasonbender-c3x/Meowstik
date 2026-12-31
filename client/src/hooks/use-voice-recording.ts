import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_SEGMENT_DURATION_MS = 5 * 60 * 1000;

export function useVoiceRecording(segmentDurationMs = DEFAULT_SEGMENT_DURATION_MS) {
  const [isRecording, setIsRecording] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const segmentChunksRef = useRef<Blob[]>([]);
  const completedSegmentsRef = useRef<Blob[]>([]);
  const rotationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldRotateRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const captureGenerationRef = useRef(0);
  const stopPromiseRef = useRef<Promise<Blob[]> | null>(null);
  const resolveStopRef = useRef<((segments: Blob[]) => void) | null>(null);

  const startRecording = useCallback(async () => {
    if (recorderRef.current?.state === "recording" || streamRef.current) return true;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return false;

    const generation = ++captureGenerationRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation !== captureGenerationRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      streamRef.current = stream;
      completedSegmentsRef.current = [];
      segmentChunksRef.current = [];
      stopRequestedRef.current = false;
      stopPromiseRef.current = null;

      const finishCapture = () => {
        streamRef.current?.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setIsRecording(false);
        resolveStopRef.current?.(completedSegmentsRef.current);
        resolveStopRef.current = null;
        stopPromiseRef.current = null;
      };

      const startSegment = () => {
        const recordingStream = streamRef.current;
        if (!recordingStream) return;
        segmentChunksRef.current = [];
        const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
          .find(type => MediaRecorder.isTypeSupported(type));
        const recorder = new MediaRecorder(recordingStream, mimeType ? { mimeType } : undefined);
        recorderRef.current = recorder;
        recorder.ondataavailable = event => {
          if (event.data.size > 0) segmentChunksRef.current.push(event.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(segmentChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          if (blob.size > 0) completedSegmentsRef.current.push(blob);

          if (shouldRotateRef.current && !stopRequestedRef.current) {
            shouldRotateRef.current = false;
            try {
              startSegment();
            } catch (error) {
              console.error("[VoiceRecording] Failed to rotate recording:", error);
              stopRequestedRef.current = true;
              finishCapture();
            }
            return;
          }

          finishCapture();
        };
        recorder.start();
        rotationTimerRef.current = setTimeout(() => {
          if (!stopRequestedRef.current && recorder.state === "recording") {
            shouldRotateRef.current = true;
            recorder.stop();
          }
        }, segmentDurationMs);
      };

      startSegment();
      setIsRecording(true);
      return true;
    } catch (error) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      console.error("[VoiceRecording] Failed to start:", error);
      return false;
    }
  }, [segmentDurationMs]);

  const stopRecording = useCallback((): Promise<Blob[]> => {
    if (stopPromiseRef.current) return stopPromiseRef.current;
    const recorder = recorderRef.current;
    if (!streamRef.current) {
      captureGenerationRef.current += 1;
      return Promise.resolve(completedSegmentsRef.current);
    }

    stopRequestedRef.current = true;
    shouldRotateRef.current = false;
    if (rotationTimerRef.current) {
      clearTimeout(rotationTimerRef.current);
      rotationTimerRef.current = null;
    }
    stopPromiseRef.current = new Promise(resolve => {
      resolveStopRef.current = resolve;
      if (recorder?.state === "recording") recorder.stop();
    });
    return stopPromiseRef.current;
  }, []);

  const clearRecording = useCallback(() => {
    completedSegmentsRef.current = [];
    segmentChunksRef.current = [];
  }, []);

  useEffect(() => () => {
    captureGenerationRef.current += 1;
    if (rotationTimerRef.current) clearTimeout(rotationTimerRef.current);
    if (recorderRef.current) {
      recorderRef.current.onstop = null;
      if (recorderRef.current.state === "recording") recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    resolveStopRef.current?.(completedSegmentsRef.current);
    resolveStopRef.current = null;
    stopPromiseRef.current = null;
  }, []);

  return { isRecording, startRecording, stopRecording, clearRecording };
}

export async function transcribeVoiceRecording(segments: Blob[], language = "en-US"): Promise<string> {
  const transcripts: string[] = [];

  for (const segment of segments) {
    const bytes = new Uint8Array(await segment.arrayBuffer());
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }

    const response = await fetch("/api/speech/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        audioBase64: btoa(binary),
        mimeType: segment.type || "audio/webm",
        language,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result.transcript !== "string" || (result.error && !result.transcript)) {
      throw new Error(result.error || "Cloud speech transcription failed");
    }
    const speakerSegments: unknown[] = Array.isArray(result.speakerSegments) ? result.speakerSegments : [];
    const normalizedSegments = speakerSegments.flatMap((segment): { speakerId: string; text: string }[] => {
      if (!segment || typeof segment !== "object") return [];
      const { speakerId, text } = segment as Record<string, unknown>;
      return typeof speakerId === "string" && speakerId.trim() && typeof text === "string" && text.trim()
        ? [{ speakerId: speakerId.trim(), text: text.trim() }]
        : [];
    });
    const speakers = new Set(normalizedSegments.map(segment => segment.speakerId));
    transcripts.push(speakers.size > 1
      ? normalizedSegments.map(segment => `${segment.speakerId}: ${segment.text}`).join("\n")
      : result.transcript.trim());
  }

  return transcripts.filter(Boolean).join(" ");
}
