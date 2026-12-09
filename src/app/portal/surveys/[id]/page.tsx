import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SurveyLanguages } from "@/app/survey/survey-languages";
import { SurveyForm } from "@/app/survey/[token]/survey-form";
import { BackButton } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { formatRef } from "@/lib/requests/ref";
import { findOwnSurvey } from "@/lib/requests/survey";
import { getSetting } from "@/lib/settings";
import { isRtl, pickLanguage } from "@/lib/survey-translation";
import { activeSurveyLanguages, surveyIn } from "@/lib/survey-translation-store";
import { submitOwnSurvey } from "./actions";

/**
 * Phase 352: a requester's own survey, opened signed in from the home's My pending surveys. The
 * emailed link's page (/survey/[token]) with the session in place of the token: the same form,
 * texts, languages and rules. Somebody else's survey, or an id that does not exist, is a 404.
 */
export default async function PortalSurveyPage({ params, searchParams }: PageProps<"/portal/surveys/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const found = await findOwnSurvey(id, user.id);
  if (found.reason === "invalid") notFound();
  const languages = await activeSurveyLanguages();
  const lang = pickLanguage(typeof sp.lang === "string" ? sp.lang : null, (await headers()).get("accept-language"), languages);
  const [requests, survey] = await Promise.all([getSetting("requests"), surveyIn(lang)]);
  const { texts } = survey;

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-2">
        <BackButton href="/portal" label="home" />
      </div>
      <div lang={lang ?? undefined} dir={lang && isRtl(lang) ? "rtl" : undefined} className="rounded-xl bg-white p-8 shadow-card">
        <SurveyLanguages current={lang} languages={languages} href={(code) => `/portal/surveys/${id}?lang=${code}`} />
        <h1 className="text-xl font-semibold">{texts.heading}</h1>
        {found.reason === "expired" ? (
          <p className="mt-4 text-sm text-slate-600">{texts.expired}</p>
        ) : (
          <>
            {found.survey ? (
              <p className="mt-1 text-sm text-slate-500">
                {formatRef(found.survey.request, requests)} · {found.survey.request.subject}
              </p>
            ) : null}
            {found.survey ? <p className="mt-4 text-sm text-slate-700">{texts.intro}</p> : null}
            {/* Saving refreshes this page (the home's list changes), and the survey then reads as
                answered. The form keeps its place in both cases, so its thanks stay on screen. */}
            <SurveyForm
              action={submitOwnSurvey.bind(null, id)}
              lang={lang ?? ""}
              texts={texts}
              levels={survey.levels}
              questions={survey.questions}
              closed={found.reason === "answered" ? texts.answered : undefined}
            />
          </>
        )}
      </div>
    </div>
  );
}
