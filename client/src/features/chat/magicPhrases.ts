export type MagicPhraseEvent =
  | { type: "wake"; phrase: string }
  | { type: "send"; phrase: string; message: string };

const WAKE_PHRASES = ["hey meowstik", "hey meowstic"];
const SEND_PHRASES = ["send it", "send"];

function matchesPhraseAtStart(text: string, phrase: string): boolean {
  return text.startsWith(phrase)
    && (text.length === phrase.length || /^[\s,;:!?]/.test(text[phrase.length] ?? ""));
}

function matchesPhraseAtEnd(text: string, phrase: string): boolean {
  const phraseStart = text.length - phrase.length;
  return phraseStart === 0 || /[\s,;:!?]/.test(text[phraseStart - 1] ?? "");
}

export function detectMagicPhraseEvents(transcript: string): MagicPhraseEvent[] {
  const trimmedTranscript = transcript.trim();
  const phraseText = trimmedTranscript.replace(/[.!?]+$/, "");
  const normalizedTranscript = phraseText.toLowerCase();
  const wakePhrase = WAKE_PHRASES.find(phrase => matchesPhraseAtStart(normalizedTranscript, phrase));
  const sendPhrase = SEND_PHRASES.find(phrase => normalizedTranscript.endsWith(phrase)
    && matchesPhraseAtEnd(normalizedTranscript, phrase));
  const events: MagicPhraseEvent[] = [];

  if (wakePhrase) {
    events.push({ type: "wake", phrase: wakePhrase });
  }

  if (sendPhrase) {
    let message = phraseText.slice(0, phraseText.length - sendPhrase.length).trim();
    if (wakePhrase) {
      message = message.slice(wakePhrase.length).replace(/^[\s,;:!?]+/, "").trim();
    }
    message = message.replace(/[.,!?;:]+$/, "").trim();
    events.push({ type: "send", phrase: sendPhrase, message });
  }

  return events;
}
