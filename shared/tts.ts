export type VerbosityMode = "mute" | "low" | "normal" | "experimental";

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

  const prose = text
    .replace(/\\n/g, "\n")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/<thinking\b[^>]*>[\s\S]*?(?:<\/thinking\s*>|$)/gi, " ")
    .replace(/\[style:\s*[a-zA-Z]+\]\s*/gi, " ")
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

export function splitTextForTTS(text: string, maxBytes = 4500): string[] {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  let chunk = "";
  for (const word of text.split(/\s+/)) {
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
  return chunks;
}
