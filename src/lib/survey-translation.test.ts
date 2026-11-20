import { describe, expect, it } from "vitest";
import {
  SURVEY_LANGUAGES,
  acceptedLanguages,
  defaultSurveyTexts,
  parseTranslation,
  pickLanguage,
  translateSurvey,
  translationFromForm,
} from "./survey-translation";

describe("survey languages", () => {
  it("lists each language once", () => {
    const codes = SURVEY_LANGUAGES.map(([c]) => c);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).not.toContain("en");
  });
});

describe("choosing the survey's language", () => {
  const active = ["fr", "pt-BR", "de", "nb"];

  it("orders the browser's languages by weight", () => {
    expect(acceptedLanguages("de;q=0.5, fr-CA, *;q=0.1, en;q=0.8")).toEqual(["fr-CA", "en", "de"]);
    expect(acceptedLanguages(null)).toEqual([]);
  });

  it("takes a language picked on the page when it is active", () => {
    expect(pickLanguage("de", "fr", active)).toBe("de");
    expect(pickLanguage("default", "fr", active)).toBeNull();
    // Not active (or unknown): falls back to the browser.
    expect(pickLanguage("it", "fr", active)).toBe("fr");
  });

  it("matches the browser exactly, then by base language", () => {
    expect(pickLanguage(null, "pt-BR,pt;q=0.9", active)).toBe("pt-BR");
    expect(pickLanguage(null, "pt-PT", active)).toBe("pt-BR");
    expect(pickLanguage(null, "fr-CA", active)).toBe("fr");
    expect(pickLanguage(null, "no", active)).toBe("nb");
  });

  it("keeps the default texts for English readers and unknown languages", () => {
    expect(pickLanguage(null, "en-GB,fr;q=0.8", active)).toBeNull();
    expect(pickLanguage(null, "ja", active)).toBeNull();
    expect(pickLanguage(null, "", active)).toBeNull();
  });
});

describe("translating the survey", () => {
  const survey = {
    questions: [
      { id: "q1", text: "Was it quick?", type: "YES_NO" },
      { id: "q2", text: "How was the service?", type: "RATING" },
    ],
    levels: ["Poor", "Good", "Excellent"],
    texts: defaultSurveyTexts({ intro: "Tell us.", thanks: "Thanks!" }),
  };

  it("uses each translated text and the default for the rest", () => {
    const t = parseTranslation({ questions: { q1: "C'était rapide ?" }, levels: { Excellent: "Excellent", Poor: "Mauvais" }, messages: { intro: "Dites-nous.", yes: "Oui" } });
    const out = translateSurvey(survey, t);
    expect(out.questions.map((q) => q.text)).toEqual(["C'était rapide ?", "How was the service?"]);
    expect(out.levels).toEqual(["Mauvais", "Good", "Excellent"]);
    expect(out.texts.intro).toBe("Dites-nous.");
    expect(out.texts.yes).toBe("Oui");
    expect(out.texts.thanks).toBe("Thanks!");
  });

  it("takes the reference's Thanks and Failure messages from the settings (Phase 256)", () => {
    const texts = defaultSurveyTexts({ intro: "Tell us.", thanks: "Sent, thank you.", beforeSend: " Your answers help us. ", failure: "Already done, thanks." });
    expect([texts.intro, texts.beforeSend, texts.thanks, texts.answered]).toEqual(["Tell us.", "Your answers help us.", "Sent, thank you.", "Already done, thanks."]);
    // Blank: no Thanks message, and the standard text for someone who already answered.
    const plain = defaultSurveyTexts({ intro: "Tell us.", thanks: "Thanks!", beforeSend: "", failure: "  " });
    expect([plain.beforeSend, plain.answered]).toEqual(["", "Thanks, we already have your answers for this request."]);
    // Translated like the other texts.
    const t = parseTranslation({ questions: {}, levels: {}, messages: { beforeSend: "Diolch.", answered: "Wedi'i wneud." } });
    const out = translateSurvey({ ...survey, texts }, t);
    expect([out.texts.beforeSend, out.texts.answered, out.texts.thanks]).toEqual(["Diolch.", "Wedi'i wneud.", "Sent, thank you."]);
  });

  it("follows a level that moved, since levels are keyed by name", () => {
    const t = parseTranslation({ questions: {}, levels: { Poor: "Mauvais" }, messages: {} });
    expect(translateSurvey({ ...survey, levels: ["Good", "Poor"] }, t).levels).toEqual(["Good", "Mauvais"]);
  });

  it("ignores what is not a text, and unknown message keys", () => {
    const t = parseTranslation({ questions: { q1: 3, q2: "  " }, levels: [], messages: { intro: "Hi", nope: "x" } });
    expect(t).toEqual({ questions: {}, levels: {}, messages: { intro: "Hi" } });
    expect(parseTranslation({ questions: null, levels: "x", messages: undefined })).toEqual({ questions: {}, levels: {}, messages: {} });
  });

  it("shows the default survey without a translation", () => {
    expect(translateSurvey(survey, null)).toBe(survey);
  });
});

describe("reading the translation form", () => {
  it("keeps the filled boxes, levels keyed by their default name", () => {
    const form = new Map([
      ["q_q1", " Rapide ? "],
      ["q_q2", ""],
      ["level_Good", "Bien"],
      ["msg_send", "Envoyer"],
      ["msg_bogus", "x"],
    ]);
    const out = translationFromForm((k) => form.get(k) ?? null, ["q1", "q2"], ["Poor", "Good"]);
    expect(out).toEqual({ questions: { q1: "Rapide ?" }, levels: { Good: "Bien" }, messages: { send: "Envoyer" } });
  });
});
