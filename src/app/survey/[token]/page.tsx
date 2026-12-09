import { headers } from "next/headers";
import { formatRef } from "@/lib/requests/ref";
import { findSurvey } from "@/lib/requests/survey";
import { getSetting } from "@/lib/settings";
import { isRtl, pickLanguage } from "@/lib/survey-translation";
import { activeSurveyLanguages, surveyIn } from "@/lib/survey-translation-store";
import { SurveyLanguages } from "../survey-languages";
import { submitSurvey } from "./actions";
import { SurveyForm } from "./survey-form";

// Public page: reached from the emailed link, no sign-in needed. The token is the credential.
// It shows in the language picked on the page, else the browser's, when a translation has it.
export default async function SurveyPage({ params, searchParams }: PageProps<"/survey/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const languages = await activeSurveyLanguages();
  const lang = pickLanguage(typeof sp.lang === "string" ? sp.lang : null, (await headers()).get("accept-language"), languages);
  const [found, requests, survey] = await Promise.all([findSurvey(token), getSetting("requests"), surveyIn(lang)]);
  const { texts } = survey;

  return (
    <main className="flex min-h-screen items-start justify-center px-4 py-12">
      <div lang={lang ?? undefined} dir={lang && isRtl(lang) ? "rtl" : undefined} className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <SurveyLanguages current={lang} languages={languages} href={(code) => `/survey/${token}?lang=${code}`} />
        <h1 className="text-xl font-semibold">{texts.heading}</h1>
        {found.reason ? (
          <p className="mt-4 text-sm text-slate-600">{texts[found.reason]}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-500">
              {formatRef(found.survey.request, requests)} · {found.survey.request.subject}
            </p>
            <p className="mt-4 text-sm text-slate-700">{texts.intro}</p>
            <SurveyForm action={submitSurvey.bind(null, token)} lang={lang ?? ""} texts={texts} levels={survey.levels} questions={survey.questions} />
          </>
        )}
      </div>
    </main>
  );
}
