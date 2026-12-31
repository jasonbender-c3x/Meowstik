import { parseSmallTalk } from "@shared/next-turn-small-talk";

const MAX_AGE_MS = 5 * 60 * 1000;

export class SmallTalkCache {
  private entries = new Map<string, { lines: string[]; createdAt: number }>();

  set(chatId: string, lines: unknown, now = Date.now()): void {
    this.entries.delete(chatId);
    if (!Array.isArray(lines)) return;
    const valid = parseSmallTalk(lines.filter((line): line is string => typeof line === "string").join("\n"));
    if (valid.length) this.entries.set(chatId, { lines: valid, createdAt: now });
  }

  consume(chatId: string, now = Date.now()): string | undefined {
    const entry = this.entries.get(chatId);
    this.entries.delete(chatId);
    if (!entry || now < entry.createdAt || now - entry.createdAt > MAX_AGE_MS) return undefined;
    return entry.lines[0];
  }
}
