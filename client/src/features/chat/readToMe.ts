export type ReadingControl =
  | "pause"
  | "resume"
  | "skip"
  | "skip-section"
  | "summarize"
  | "slower"
  | "faster"
  | "bookmark";

export function extractUrls(text: string): string[] {
  return Array.from(
    text.matchAll(/https?:\/\/[^\s<>"']+/gi),
    (match) => match[0].replace(/[),.!?;:]+$/, ""),
  ).filter(Boolean);
}

export function parseReadingControl(text: string): ReadingControl | undefined {
  const command = text.trim().toLowerCase().replace(/[.!?]+$/, "");
  if (/^(pause|pause reading)$/.test(command)) return "pause";
  if (/^(resume|keep going|continue reading|read on)$/.test(command)) return "resume";
  if (/^skip this section$/.test(command)) return "skip-section";
  if (/^(skip|next article)$/.test(command)) return "skip";
  if (/^(bookmark this|save for later)$/.test(command)) return "bookmark";
  if (/^(summarize the rest|just give me the gist)$/.test(command)) return "summarize";
  if (/^(slow down|slower)$/.test(command)) return "slower";
  if (/^(speed up|faster)$/.test(command)) return "faster";
  return undefined;
}

export function splitTextForSpeech(text: string, maxLength = 700): string[] {
  const chunks: string[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    const sentences = paragraph.match(/[^.!?]+[.!?]+(?:["')\]]+)?|[^.!?]+$/g) ?? [];
    let current = "";
    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;
      if (current && current.length + sentence.length + 1 > maxLength) {
        chunks.push(current);
        current = "";
      }
      if (sentence.length > maxLength) {
        if (current) chunks.push(current);
        current = "";
        for (let offset = 0; offset < sentence.length; offset += maxLength) {
          chunks.push(sentence.slice(offset, offset + maxLength));
        }
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}
