export interface LocalSpeechAudio {
  audioBase64: string;
  mimeType: string;
}

export async function playLocalFirst(
  audio: LocalSpeechAudio | null,
  playLocal: (audio: LocalSpeechAudio) => Promise<boolean>,
  speakFallback: () => Promise<void>,
): Promise<void> {
  if (audio && await playLocal(audio)) return;
  await speakFallback();
}

let localTtsUnavailable = false;

export async function requestLocalSpeech(
  text: string,
  signal?: AbortSignal,
): Promise<LocalSpeechAudio | null> {
  if (localTtsUnavailable) return null;

  try {
    const response = await fetch("/api/speech/local", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
    if (!response.ok) {
      if ([401, 403, 404].includes(response.status) || response.status >= 500) {
        localTtsUnavailable = true;
      }
      return null;
    }

    const audio = await response.json();
    if (typeof audio.audioBase64 !== "string" || !audio.audioBase64) return null;
    return {
      audioBase64: audio.audioBase64,
      mimeType: typeof audio.mimeType === "string" ? audio.mimeType : "audio/wav",
    };
  } catch {
    if (!signal?.aborted) localTtsUnavailable = true;
    return null;
  }
}
