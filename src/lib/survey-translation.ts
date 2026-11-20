// Survey translations (Setup > Survey translations): the survey's questions, satisfaction levels
// and page texts in another language. A blank or missing text shows the default one, and answers
// are always stored in the default language, so results and scores stay comparable.

/** The languages a translation can be for, by name. The default texts are the desk's own. */
export const SURVEY_LANGUAGES: readonly (readonly [code: string, name: string])[] = [
  ["ar", "Arabic"],
  ["pt-BR", "Brazilian Portuguese"],
  ["bg", "Bulgarian"],
  ["zh-CN", "Chinese (Simplified)"],
  ["zh-TW", "Chinese (Traditional)"],
  ["hr", "Croatian"],
  ["cs", "Czech"],
  ["da", "Danish"],
  ["nl", "Dutch"],
  ["et", "Estonian"],
  ["fi", "Finnish"],
  ["nl-BE", "Flemish"],
  ["fr", "French"],
  ["ka", "Georgian"],
  ["de", "German"],
  ["el", "Greek"],
  ["he", "Hebrew"],
  ["hi", "Hindi"],
  ["hu", "Hungarian"],
  ["is", "Icelandic"],
  ["id", "Indonesian"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["lv", "Latvian"],
  ["lt", "Lithuanian"],
  ["mk", "Macedonian"],
  ["nb", "Norwegian"],
  ["pl", "Polish"],
  ["pt", "Portuguese"],
  ["ro", "Romanian"],
  ["ru", "Russian"],
  ["es", "Spanish"],
  ["sv", "Swedish"],
  ["th", "Thai"],
  ["tr", "Turkish"],
  ["uk", "Ukrainian"],
  ["vi", "Vietnamese"],
  ["cy", "Welsh"],
];

const NAMES = new Map(SURVEY_LANGUAGES.map(([code, name]) => [code, name]));
const RTL = new Set(["ar", "he"]);

export const isSurveyLanguage = (code: string) => NAMES.has(code);
export const languageName = (code: string) => NAMES.get(code) ?? code;
export const isRtl = (code: string) => RTL.has(code);

/**
 * The page's texts, as the translation form lists them. Phase 256 names them as the reference's
 * Survey Settings do: Welcome, Thanks (above the Send button), Success and Failure messages.
 */
export const SURVEY_MESSAGES = [
  ["heading", "Heading"],
  ["intro", "Welcome message"],
  ["comment", "Comment box"],
  ["yes", "Yes"],
  ["no", "No"],
  ["beforeSend", "Thanks message (above the Send button)"],
  ["send", "Send button"],
  ["thanks", "Success message"],
  ["required", "When answers are missing"],
  ["choose", "Under an unanswered question"],
  ["answered", "Failure message (already answered)"],
  ["expired", "Expired link"],
  ["invalid", "Link not valid"],
] as const;

export type SurveyMessageKey = (typeof SURVEY_MESSAGES)[number][0];
export type SurveyTexts = Record<SurveyMessageKey, string>;

/** The fixed texts; the welcome, thanks, success and failure messages come from the survey settings. */
export const SURVEY_PAGE_TEXT: Omit<SurveyTexts, "intro" | "thanks" | "beforeSend"> = {
  heading: "How did we do?",
  comment: "Anything else you want to tell us?",
  yes: "Yes",
  no: "No",
  send: "Send feedback",
  required: "Please answer each question.",
  choose: "Choose an answer.",
  answered: "Thanks, we already have your answers for this request.",
  expired: "This survey has expired.",
  invalid: "This survey link is not valid.",
};

export const defaultSurveyTexts = (settings: { intro: string; thanks: string; beforeSend?: string; failure?: string }): SurveyTexts => ({
  ...SURVEY_PAGE_TEXT,
  intro: settings.intro,
  thanks: settings.thanks,
  beforeSend: settings.beforeSend?.trim() ?? "",
  // A blank failure message keeps the standard text.
  answered: settings.failure?.trim() || SURVEY_PAGE_TEXT.answered,
});

export type TranslationTexts = {
  questions: Record<string, string>;
  levels: Record<string, string>;
  messages: Partial<Record<SurveyMessageKey, string>>;
};

const MESSAGE_KEYS = new Set<string>(SURVEY_MESSAGES.map(([k]) => k));
const MAX = { question: 500, level: 60, message: 1000 };

/** The strings of a stored map, trimmed and cut to `max`; blank ones are left out. */
function strings(value: unknown, max: number, keep: (k: string) => boolean = () => true) {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== "string" || !keep(k)) continue;
    const text = v.trim().slice(0, max);
    if (text) out[k] = text;
  }
  return out;
}

/** A stored translation's texts, whatever the stored JSON holds. */
export function parseTranslation(row: { questions: unknown; levels: unknown; messages: unknown }): TranslationTexts {
  return {
    questions: strings(row.questions, MAX.question),
    levels: strings(row.levels, MAX.level),
    messages: strings(row.messages, MAX.message, (k) => MESSAGE_KEYS.has(k)),
  };
}

/**
 * The texts posted by the translation form: `q_<question id>`, `level_<default name>` and
 * `msg_<key>`. A level's box carries its name, so a level moved while the form was open still
 * gets its own text. Blank boxes are left out.
 */
export function translationFromForm(get: (name: string) => string | null, questionIds: string[], levelNames: string[]): TranslationTexts {
  const pick = (name: string, max: number) => (get(name) ?? "").trim().slice(0, max);
  const questions: Record<string, string> = {};
  for (const id of questionIds) {
    const text = pick(`q_${id}`, MAX.question);
    if (text) questions[id] = text;
  }
  const levels: Record<string, string> = {};
  for (const name of levelNames) {
    const text = pick(`level_${name}`, MAX.level);
    if (text) levels[name] = text;
  }
  const messages: Partial<Record<SurveyMessageKey, string>> = {};
  for (const [key] of SURVEY_MESSAGES) {
    const text = pick(`msg_${key}`, MAX.message);
    if (text) messages[key] = text;
  }
  return { questions, levels, messages };
}

export type SurveyQuestionText = { id: string; text: string; type: string };

/** The survey as shown: each text translated where the translation has it, else the default. */
export function translateSurvey(
  survey: { questions: SurveyQuestionText[]; levels: string[]; texts: SurveyTexts },
  translation: TranslationTexts | null,
) {
  if (!translation) return survey;
  return {
    questions: survey.questions.map((q) => ({ ...q, text: translation.questions[q.id] ?? q.text })),
    levels: survey.levels.map((name) => translation.levels[name] ?? name),
    texts: Object.fromEntries(
      Object.entries(survey.texts).map(([k, v]) => [k, translation.messages[k as SurveyMessageKey] ?? v]),
    ) as SurveyTexts,
  };
}

/** The language tags of an Accept-Language header, most wanted first. */
export function acceptedLanguages(header: string | null | undefined) {
  return (header ?? "")
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim(), weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((t) => t.tag && t.tag !== "*" && t.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i)
    .map((t) => t.tag);
}

// Browsers send "no" or "nn" for Norwegian; the list has "nb".
const ALIAS: Record<string, string> = { no: "nb", nn: "nb" };
const base = (tag: string) => {
  const b = tag.toLowerCase().split("-")[0];
  return ALIAS[b] ?? b;
};

/**
 * The translation to show, or null for the default texts. A language picked on the page wins
 * ("default" picks the default texts); then the browser's languages in order. A language that
 * is only the default's (English) stops the search, so English readers get the default texts.
 */
export function pickLanguage(requested: string | null | undefined, acceptLanguage: string | null | undefined, active: string[]) {
  if (requested === "default") return null;
  if (requested && active.includes(requested)) return requested;
  for (const tag of acceptedLanguages(acceptLanguage)) {
    const exact = active.find((c) => c.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    if (base(tag) === "en") return null;
    const sameBase = active.find((c) => c.toLowerCase() === base(tag)) ?? active.find((c) => base(c) === base(tag));
    if (sameBase) return sameBase;
  }
  return null;
}
