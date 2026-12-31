/**
 * =============================================================================
 * SHARED TTS TEXT HELPERS
 * =============================================================================
 *
 * Speech preparation for the Google and optional ElevenLabs voice chains.
 *
 * CALLING CONTRACT — READ THIS BEFORE USING sanitizeTextForTTS:
 * ------------------------------------------------------------
 * The [style: ...] stage-direction tag is parsed EXACTLY ONCE, at the top
 * of the TTS path, by parseVoiceStyle() in server/services/style-parser.ts.
 * That produces a ParsedSpeech { style, cleanText } and the style travels
 * with the text from then on. sanitizeTextForTTS() only ever receives the
 * already-parsed cleanText — never raw model output, never a live style tag.
 *
 * This matters because PR #180 ("Sanitize TTS output and enforce verbosity
 * modes", merged Dec 3, 2026) originally added a sanitizer with the same
 * name and shape but called it on RAW text before the style was parsed, so
 * the tag was destroyed in the fallback TTS path before the TTS integration
 * could read it and the voice fell back to neutral. This file keeps the
 * opposite ordering — parse first, sanitize second — and every call site
 * must follow it.
 *
 * The sanitizer still strips any leftover [style: ...] tags it finds in the
 * text (for example a second tag mid-paragraph). That is safe here because
 * the style was already captured separately and carried in `style`; the
 * leftover tag in the text is redundant, not the source of truth.
 */

import { stripSmallTalk } from "./next-turn-small-talk";

export type VerbosityMode = "mute" | "low" | "normal" | "experimental";

/**
 * Prepares already style-parsed text for speech.
 *
 * Input MUST be the cleanText from parseVoiceStyle(), not raw model output.
 * Removes things that should never be spoken aloud — fenced code blocks,
 * <thinking> blocks, leftover style tags, markdown links (kept as plain
 * link text), bare URLs, HTML tags, headings and markdown formatting —
 * and normalizes escaped newlines. Applies the verbosity mode:
 * - mute: nothing is spoken.
 * - low: a brief summary — the first paragraph, first two sentences,
 *   capped at 300 characters.
 * - normal / experimental: all non-code prose.
 */
export function sanitizeTextForTTS(text: string, verbosityMode: VerbosityMode = "normal"): string {
  if (verbosityMode === "mute") return "";
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === "object") return "";
    } catch {
      // Markdown links and ordinary prose may also start with a bracket.
    }
  }

  const prose = stripSmallTalk(text)
    .replace(/\\n/g, "\n")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/<thinking\b[^>]*>[\s\S]*?(?:<\/thinking\s*>|$)/gi, " ")
    // Leftover style tags only — the live tag was already parsed out and
    // carried separately by parseVoiceStyle(); see the file header.
    .replace(/\[style:\s*[a-zA-Z]+\]\s*/gi, " ")
    .replace(/\[(?:style|emotion|tone|voice|speaking\s*style)\s*:[^\]]*\]\s*/gi, " ")
    .replace(/<\s*(?:style|emotion|tone|voice)(?:\s+[^>]*)?>[\s\S]*?<\s*\/\s*(?:style|emotion|tone|voice)\s*>/gi, " ")
    .replace(/(?:\*|_){1,2}\s*(?:laughs?|chuckles?|sighs?|gasps?| pauses?|whispers?| sings?)\s*(?:\*|_){1,2}/gi, " ")
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+|www\.\S+/gi, "")
    .replace(/<[^<>]*>/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[`*_~]/g, "")
    .trim();

  const paragraphs = prose.split(/\n\s*\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (verbosityMode !== "low") return paragraphs.join(". ").replace(/([.!?])\. /g, "$1 ");

  const first = paragraphs[0] || "";
  const sentences = first.match(/.*?(?:[.!?]+(?=\s|$)|$)/g)?.filter(Boolean) || [first];
  const summary = sentences.slice(0, 2).join("").trim();
  if (summary.length <= 300) return summary;
  const boundary = summary.slice(0, 300).match(/^.*[.!?](?=\s|$)/);
  if (boundary) return boundary[0];
  const shortened = summary.slice(0, 300);
  const lastSpace = shortened.lastIndexOf(" ");
  return (lastSpace > 0 ? shortened.slice(0, lastSpace) : shortened).trim();
}

/**
 * Splits already-sanitized text into sentence-sized, UTF-8-bounded chunks for
 * TTS requests. Sentence boundaries are preferred so normal responses do not
 * become one giant audio file; unusually long sentences are still split at
 * word boundaries and, when necessary, by character.
 */
export function splitTextForTTS(text: string, maxBytes = 4500): string[] {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  // [\s\S] (not .) so matching spans newlines: unpunctuated lines such as
  // `gh` table rows must not be dropped from spoken terminal output.
  const sentences = text.match(/[\s\S]*?(?:[.!?]+(?=\s|$)|$)/g)?.filter(Boolean) || [];

  for (const sentence of sentences) {
    let chunk = "";
    for (const word of sentence.trim().split(/\s+/)) {
      if (!word) continue;
      const candidate = chunk ? `${chunk} ${word}` : word;
      if (encoder.encode(candidate).length <= maxBytes) {
        chunk = candidate;
        continue;
      }
      if (chunk) chunks.push(chunk);
      chunk = "";
      for (const char of word) {
        if (encoder.encode(chunk + char).length > maxBytes) {
          if (chunk) chunks.push(chunk);
          chunk = "";
        }
        chunk += char;
      }
    }
    if (chunk) chunks.push(chunk);
  }

  return chunks;
}
