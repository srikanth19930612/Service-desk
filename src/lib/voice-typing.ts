// Phase 445: voice typing. The browser turns speech into text by itself; what is here only tidies
// the words. No AI service and nothing to pay.

/** Languages a technician may speak. The words are typed in that language: nothing is translated. */
export const SPOKEN_LANGUAGES = [
  { id: "en-IN", label: "English" },
  { id: "hi-IN", label: "Hindi" },
  { id: "te-IN", label: "Telugu" },
  { id: "ta-IN", label: "Tamil" },
  { id: "kn-IN", label: "Kannada" },
  { id: "ml-IN", label: "Malayalam" },
  { id: "mr-IN", label: "Marathi" },
  { id: "bn-IN", label: "Bengali" },
  { id: "gu-IN", label: "Gujarati" },
] as const;

/**
 * The words heard so far. Some phones send each longer version of a sentence as a new result, so
 * one that only carries on the one before takes its place.
 */
export function heardText(results: string[]): string {
  const parts: string[] = [];
  for (const raw of results) {
    const said = raw.replace(/\s+/g, " ").trim();
    if (!said) continue;
    const last = parts.at(-1);
    if (last && (said === last || said.toLowerCase().startsWith(`${last.toLowerCase()} `))) parts[parts.length - 1] = said;
    else parts.push(said);
  }
  return parts.join(" ");
}

/** English speech with its spoken signs written ("full stop", "comma", "next line"), and sentences that start with a capital and end. */
export function tidySpoken(said: string, language: string): string {
  const text = said.replace(/\s+/g, " ").trim();
  if (!text || !language.startsWith("en")) return text;
  return text
    .replace(/\s*\bnew paragraph\b\s*/gi, "\n\n")
    .replace(/\s*\bnext line\b\s*/gi, "\n")
    .replace(/\s*\bfull stop\b/gi, ".")
    .replace(/\s*\bquestion mark\b/gi, "?")
    .replace(/\s*\bcomma\b/gi, ",")
    .split("\n")
    .map((line) => {
      const t = line.trim().replace(/(^|[.?!]\s+)(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
      return t && !/[.?!,:;]$/.test(t) ? `${t}.` : t;
    })
    .join("\n")
    .trim();
}

/** "Hello Asha Rao," for a reply; none when the name is really a mail address. */
export const greetingFor = (name: string) => (name.trim() && !name.includes("@") ? `Hello ${name.trim()},` : null);
