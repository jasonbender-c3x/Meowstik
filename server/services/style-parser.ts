
import { VoiceStyle } from "../../shared/voice-styles.js";

/**
 * The result of parsing a voice-style tag exactly once.
 *
 * The style and the text travel together through the whole TTS chain as one
 * value. Downstream stages MUST NOT re-parse the tag out of the text: the
 * style lives here, in `style`, and the text in `cleanText` no longer
 * carries a live tag. Display code strips tags separately with
 * stripAllVoiceTags; that is display-only and never feeds the voice chain.
 */
export interface ParsedSpeech {
  style: VoiceStyle;
  cleanText: string;
}

/**
 * Extracts voice style tags from LLM response text.
 * Tags are in the format [style: <style_name>]
 * 
 * Example: "[style: cheerful] Hello world!" -> { style: VoiceStyle.Cheerful, text: "Hello world!" }
 */
export function parseVoiceStyle(text: string): ParsedSpeech {
  // Regex to match [style: name] at the start of the string (case insensitive)
  const bracketRegex = /^\[style:\s*([a-zA-Z]+)\]\s*/i;
  // Regex to match "emotion:" prefix (e.g. "cheerfully: Hello")
  const prefixRegex = /^([a-zA-Z]+):\s*/i;
  
  let match = text.match(bracketRegex);
  let styleName = "";
  
  // Check for [style: name]
  if (match && match[1]) {
    styleName = match[1].toLowerCase();
    const cleanText = text.replace(bracketRegex, "").trim();
    
    const matchedStyle = Object.values(VoiceStyle).find(
      s => s.toLowerCase() === styleName
    );

    if (matchedStyle) {
      return { style: matchedStyle, cleanText };
    }
  } 
  
  // Check for "emotion:" prefix if no bracket match
  match = text.match(prefixRegex);
  if (match && match[1]) {
       let potentialStyle = match[1].toLowerCase();
       let cleanText = text;
       
       // Simple normalization: remove 'ly' suffix (cheerfully -> cheerful)
       if (potentialStyle.endsWith('ly')) {
         potentialStyle = potentialStyle.slice(0, -2);
       }
       
       // Verify it's a valid style before stripping
       const matchedStyle = Object.values(VoiceStyle).find(
          s => s.toLowerCase() === potentialStyle
       );

       if (matchedStyle) {
          cleanText = text.replace(prefixRegex, "").trim();
          return { style: matchedStyle, cleanText };
       }
  }
  
  // Return default neutral style if no tag found or invalid tag
  return {
    style: VoiceStyle.Neutral,
    cleanText: text
  };
}

/**
 * Strips ALL [style: x] tags from anywhere in the text (not just the start).
 * Use this when displaying AI responses in the chat UI.
 */
export function stripAllVoiceTags(text: string): string {
  return text.replace(/\[style:\s*[a-zA-Z]+\]\s*/gi, "").trim();
}

