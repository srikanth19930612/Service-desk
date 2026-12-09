import { SurveyLanguages } from "@/app/survey/survey-languages";
import { submitSurvey } from "@/app/survey/[token]/actions";
import { SurveyForm } from "@/app/survey/[token]/survey-form";
import { ButtonLink, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isRtl, languageName } from "@/lib/survey-translation";
import { surveyIn } from "@/lib/survey-translation-store";

// The survey as requesters see it, read-only. Any translation can be previewed, a disabled one
// too, so it can be checked before it is enabled.
export default async function SurveyPreviewPage({ searchParams }: PageProps<"/admin/survey-preview">) {
  await requireAdmin("admin.portal");
  const sp = await searchParams;
  const rows = await db.surveyTranslation.findMany({ select: { language: true, isActive: true }, orderBy: { language: "asc" } });
  const languages = rows.map((r) => r.language);
  const lang = typeof sp.lang === "string" && languages.includes(sp.lang) ? sp.lang : null;
  const survey = await surveyIn(lang, false);
  const disabled = rows.some((r) => r.language === lang && !r.isActive);

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Survey preview"
        description={`The survey as requesters see it${lang ? `, in ${languageName(lang)}` : ""}.${disabled ? " This translation is disabled, so requesters do not see it yet." : ""}`}
        actions={
          <ButtonLink href="/admin/survey-translations" variant="secondary">
            Survey translations
          </ButtonLink>
        }
      />
      <div lang={lang ?? undefined} dir={lang && isRtl(lang) ? "rtl" : undefined} className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <SurveyLanguages current={lang} languages={languages} href={(code) => `/admin/survey-preview?lang=${code}`} />
        <h2 className="text-xl font-semibold">{survey.texts.heading}</h2>
        <p className="mt-1 text-sm text-slate-500" lang="en">
          The request&apos;s number and subject
        </p>
        <p className="mt-4 text-sm text-slate-700">{survey.texts.intro}</p>
        <SurveyForm action={submitSurvey.bind(null, "")} lang={lang ?? ""} texts={survey.texts} levels={survey.levels} questions={survey.questions} preview />
      </div>
    </div>
  );
}
