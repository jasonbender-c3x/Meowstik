/**
 * Streaming sentence splitter for progressive TTS.
 * Feeds on SSE text deltas, skips fenced code blocks, and emits sanitized
 * sentences as soon as they complete.
 */

export type StreamingSpeechMode = "mute" | "low" | "normal" | "experimental";

const LOW_MODE_MAX_SENTENCES = 2;
const FENCE = "```";

export function sanitizeForSpeech(text: string): string {
  return text
    .replace(/```\w*\n?/g, "")
    .replace(/```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[(?:style|emotion|tone|voice|speaking\s*style)\s*:[^\]]*\]\s*/gi, "")
    .replace(/<\s*(?:style|emotion|tone|voice)(?:\s+[^>]*)?>[\s\S]*?<\s*\/\s*(?:style|emotion|tone|voice)\s*>/gi, "")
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

export class StreamingSentenceSplitter {
  private buffer = "";
  private inCodeBlock = false;
  private emitted = 0;
  private finished = false;

  constructor(private mode: StreamingSpeechMode = "normal") {
    this.finished = mode === "mute";
  }

  get isInCodeBlock(): boolean {
    return this.inCodeBlock;
  }

  push(delta: string): string[] {
    if (this.finished) return [];
    this.buffer += delta;
    return this.drain(false);
  }

  flush(): string[] {
    if (this.finished) return [];
    const out = this.drain(true);
    this.buffer = "";
    return out;
  }

  private emit(raw: string, out: string[], paragraphEnd = false) {
    if (this.finished) return;
    const sentence = sanitizeForSpeech(raw);
    if (sentence && /[\p{L}\p{N}]/u.test(sentence)) {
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
      const re = /[.!?]+(?=\s)|\n[ \t]*\n/;
      const m = re.exec(region);
      if (m) {
        const end = m.index + m[0].length;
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
