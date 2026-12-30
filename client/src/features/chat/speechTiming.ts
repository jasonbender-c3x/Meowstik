export interface TimedWord {
  start: number;
  end: number;
  startTime: number;
  endTime: number;
}

function syllables(word: string): number {
  const letters = word.toLowerCase().replace(/[^a-z]/g, "");
  const groups = letters.match(/[aeiouy]+/g)?.length ?? 0;
  return Math.max(1, groups - (groups > 1 && /[^aeiouy]e$/.test(letters) ? 1 : 0));
}

export function estimateWordTimings(text: string, duration: number): TimedWord[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];

  const sentences = Array.from(text.matchAll(/[\s\S]+?(?:[.!?]+(?=\s|$)|\n+|$)/g));
  const groups = sentences.map((sentence) => {
    const words = Array.from(sentence[0].matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu))
      .map((word) => ({
        start: sentence.index! + word.index!,
        end: sentence.index! + word.index! + word[0].length,
        weight: syllables(word[0]),
      }));
    return { words, weight: words.reduce((sum, word) => sum + word.weight, 0) };
  }).filter((group) => group.weight > 0);

  const total = groups.reduce((sum, group) => sum + group.weight, 0);
  let elapsedWeight = 0;
  return groups.flatMap((group) => group.words.map((word) => {
    const startTime = duration * elapsedWeight / total;
    elapsedWeight += word.weight;
    return { start: word.start, end: word.end, startTime, endTime: duration * elapsedWeight / total };
  }));
}

export function wordAtTime(words: TimedWord[], time: number): TimedWord | null {
  if (!Number.isFinite(time) || time < 0) return null;
  return words.find((word) => time >= word.startTime && time < word.endTime) ?? null;
}
