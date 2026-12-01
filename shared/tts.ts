export type VerbosityMode = "mute" | "low" | "normal" | "experimental";

export function sanitizeTextForTTS(text: string, verbosityMode: VerbosityMode = "normal"): string {
  if (verbosityMode === "mute") return "";

  const prose = text
    .replace(/\\n/g, "\n")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/\[style:\s*[a-zA-Z]+\]\s*/gi, "")
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+|www\.\S+/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[`*_~]/g, "")
    .trim();

  const paragraphs = prose.split(/\n\s*\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (verbosityMode !== "low") return paragraphs.join(". ").replace(/([.!?])\. /g, "$1 ");

  const first = paragraphs[0] || "";
  const sentences = first.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || [first];
  const summary = sentences.slice(0, 2).join("").trim();
  if (summary.length <= 300) return summary;
  const boundary = summary.slice(0, 300).match(/^.*[.!?](?=\s|$)/);
  if (boundary) return boundary[0];
  const shortened = summary.slice(0, 300);
  const lastSpace = shortened.lastIndexOf(" ");
  return (lastSpace > 0 ? shortened.slice(0, lastSpace) : shortened).trim();
}
