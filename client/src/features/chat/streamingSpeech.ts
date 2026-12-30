/**
 * Streaming sentence splitter for progressive TTS.
 * Feeds on SSE text deltas, skips fenced code blocks, and emits sanitized
 * sentences as soon as they complete.
 */

import { SmallTalkFilter, stripSmallTalk } from "@shared/next-turn-small-talk";

export type StreamingSpeechMode = "mute" | "low" | "normal" | "experimental";

const LOW_MODE_MAX_SENTENCES = 2;
const FENCE = "```";
const LEADING_STYLE_TAG_RE = /^(\[style:\s*[a-zA-Z]+\])\s*/i;
const INLINE_STYLE_TAG_RE = /\[style:\s*[a-zA-Z]+\]/i;

export class ThinkingTextFilter {
  private buffer = "";
  private inThinking = false;

  push(text: string): string {
    this.buffer += text;
    let visible = "";
    while (this.buffer) {
      const marker = this.inThinking ? "</thinking>" : "<thinking>";
      const index = new RegExp(marker, "i").exec(this.buffer)?.index ?? -1;
      if (index >= 0) {
        if (!this.inThinking) visible += this.buffer.slice(0, index);
        this.buffer = this.buffer.slice(index + marker.length);
        this.inThinking = !this.inThinking;
        continue;
      }
      let keep = Math.min(this.buffer.length, marker.length - 1);
      while (keep && !marker.startsWith(this.buffer.slice(-keep).toLowerCase())) keep--;
      if (!this.inThinking) visible += this.buffer.slice(0, this.buffer.length - keep);
      this.buffer = this.buffer.slice(this.buffer.length - keep);
      break;
    }
    return visible;
  }

  flush(): string {
    const visible = this.inThinking ? "" : this.buffer;
    this.buffer = "";
    this.inThinking = false;
    return visible;
  }
}

export function sanitizeForSpeech(text: string): string {
  return stripSmallTalk(text)
    .replace(/```\w*\n?/g, "")
    .replace(/```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[(?:style|emotion|tone|voice|speaking\s*style)\s*:[^\]]*\]\s*/gi, "")
    .replace(/<\s*(?:style|emotion|tone|voice)(?:\s+[^>]*)?>[\s\S]*?<\s*\/\s*(?:style|emotion|tone|voice)\s*>/gi, " ")
    .replace(/(?:\*|_){1,2}\s*(?:laughs?|chuckles?|sighs?|gasps?| pauses?|whispers?| sings?)\s*(?:\*|_){1,2}/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/#{1,6}\s*/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[_~]/g, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, " ")
    .trim();
}

/**
 * Sanitizes text for API TTS while preserving a single leading `[style: name]`
 * tag so `/api/tts/generate` (`parseVoiceStyle`) can apply expressive pacing
 * and ElevenLabs persona selection per sentence or atomic phrase.
 */
export function sanitizeForStyledSpeech(text: string): string {
  const trimmed = text.trimStart();
  const tagMatch = trimmed.match(LEADING_STYLE_TAG_RE);
  const clean = sanitizeForSpeech(trimmed);
  if (!clean) return "";
  return tagMatch ? `${tagMatch[1]} ${clean}` : clean;
}

export class StreamingSentenceSplitter {
  private buffer = "";
  private inCodeBlock = false;
  private emitted = 0;
  private finished = false;
  private smallTalkFilter = new SmallTalkFilter();

  constructor(private mode: StreamingSpeechMode = "normal") {
    this.finished = mode === "mute";
  }

  get isInCodeBlock(): boolean {
    return this.inCodeBlock;
  }

  push(delta: string): string[] {
    if (this.finished) return [];
    this.buffer += this.smallTalkFilter.push(delta);
    return this.drain(false);
  }

  flush(): string[] {
    if (this.finished) return [];
    this.buffer += this.smallTalkFilter.flush();
    const out = this.drain(true);
    this.buffer = "";
    return out;
  }

  private emit(raw: string, out: string[], paragraphEnd = false) {
    if (this.finished) return;
    const sentence = sanitizeForStyledSpeech(raw);
    const plain = sanitizeForSpeech(raw);
    if (sentence && plain && /[\p{L}\p{N}]/u.test(plain)) {
      out.push(sentence);
      this.emitted++;
    }
    if (
      this.mode === "low" &&
      (paragraphEnd || this.emitted >= LOW_MODE_MAX_SENTENCES) &&
      this.emitted > 0
    ) {
      this.finished = true;
    }
  }

  private drain(final: boolean): string[] {
    const out: string[] = [];
    while (!this.finished) {
      if (this.inCodeBlock) {
        const end = this.buffer.indexOf(FENCE);
        if (end === -1) {
          // keep a possible partial fence at the end
          this.buffer = this.buffer.slice(-(FENCE.length - 1));
          if (final) this.buffer = "";
          break;
        }
        this.buffer = this.buffer.slice(end + FENCE.length);
        this.inCodeBlock = false;
        // drop the language tag on the opening line is not needed: handled below
        continue;
      }

      const fence = this.buffer.indexOf(FENCE);
      const region = fence === -1 ? this.buffer : this.buffer.slice(0, fence);

      // Atomic mid-sentence [style: ...] split: if a style tag appears after
      // existing prose (not at index 0), emit the preceding phrase first so
      // the new tag starts its own styled TTS chunk.
      const trimmedStartOffset = region.length - region.trimStart().length;
      const leadingTag = region.slice(trimmedStartOffset).match(LEADING_STYLE_TAG_RE);
      const searchFrom = trimmedStartOffset + (leadingTag ? leadingTag[0].length : 0);
      const nextStyleMatch = INLINE_STYLE_TAG_RE.exec(region.slice(searchFrom));
      const nextStyleIdx = nextStyleMatch ? searchFrom + nextStyleMatch.index : -1;

      const re = /[.!?]+(?=\s)|\n[ \t]*\n/;
      const m = re.exec(region);
      const sentEnd = m ? m.index + m[0].length : -1;

      if (nextStyleIdx !== -1 && (sentEnd === -1 || nextStyleIdx < sentEnd)) {
        const prefix = region.slice(0, nextStyleIdx);
        if (sanitizeForSpeech(prefix)) {
          this.emit(prefix, out, false);
          this.buffer = this.buffer.slice(nextStyleIdx);
          continue;
        }
      }

      if (m) {
        const end = sentEnd;
        const isParagraph = m[0].startsWith("\n");
        this.emit(region.slice(0, end), out, isParagraph);
        this.buffer = this.buffer.slice(end);
        continue;
      }
      if (fence !== -1) {
        this.emit(region, out);
        this.buffer = this.buffer.slice(fence + FENCE.length);
        this.inCodeBlock = true;
        continue;
      }
      if (final) {
        this.emit(region, out);
        this.buffer = "";
      }
      break;
    }
    return out;
  }
}
