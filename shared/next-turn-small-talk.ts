import { VoiceStyle } from "./voice-styles";

const OPEN = "<next_turn_small_talk>";
const CLOSE = "</next_turn_small_talk>";
const styles = new Set<string>(Object.values(VoiceStyle));

export function parseSmallTalk(block: string): string[] {
  return block.split(/\r?\n/).map((line) => line.trim()).filter((line) => {
    const match = /^\[style:\s*([a-z]+)\]\s+(.+)$/i.exec(line);
    return !!match && styles.has(match[1].toLowerCase()) &&
      match[2].length <= 200 && !/[<>]/.test(match[2]);
  }).slice(0, 3);
}

export class SmallTalkFilter {
  private buffer = "";
  private hidden = false;
  private block = "";
  readonly lines: string[] = [];

  push(text: string): string {
    this.buffer += text;
    let visible = "";
    while (this.buffer) {
      const marker = this.hidden ? CLOSE : OPEN;
      const index = new RegExp(marker, "i").exec(this.buffer)?.index ?? -1;
      if (index >= 0) {
        if (this.hidden) {
          this.block = (this.block + this.buffer.slice(0, index)).slice(0, 4096);
          this.lines.push(...parseSmallTalk(this.block));
          this.block = "";
        } else {
          visible += this.buffer.slice(0, index);
        }
        this.buffer = this.buffer.slice(index + marker.length);
        this.hidden = !this.hidden;
        continue;
      }
      let keep = Math.min(this.buffer.length, marker.length - 1);
      while (keep > 0 && !marker.startsWith(this.buffer.slice(-keep).toLowerCase())) keep--;
      const ready = this.buffer.slice(0, this.buffer.length - keep);
      if (this.hidden) this.block = (this.block + ready).slice(0, 4096);
      else visible += ready;
      this.buffer = this.buffer.slice(this.buffer.length - keep);
      break;
    }
    return visible;
  }

  flush(): string {
    const visible = this.hidden || (this.buffer && OPEN.startsWith(this.buffer.toLowerCase()))
      ? "" : this.buffer;
    this.buffer = "";
    this.block = "";
    this.hidden = false;
    return visible;
  }
}

export function stripSmallTalk(text: string): string {
  const filter = new SmallTalkFilter();
  return filter.push(text) + filter.flush();
}
