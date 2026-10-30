import { notFound } from "next/navigation";
import { ButtonLink, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { languageName, parseTranslation } from "@/lib/survey-translation";
import { defaultSurvey } from "@/lib/survey-translation-store";
import { TranslationForm } from "../translation-form";

export default async function SurveyTranslationPage({ params }: PageProps<"/admin/survey-translations/[id]">) {
  await requireAdmin("admin.portal");
  const { id } = await params;
  const [row, survey] = await Promise.all([db.surveyTranslation.findUnique({ where: { id } }), defaultSurvey()]);
  if (!row) notFound();
  return (
    <div className="space-y-4">
      <PageHeader
        title={`${languageName(row.language)} survey translation`}
        description={row.isActive ? "Enabled: requesters can see the survey in this language." : "Disabled: requesters do not see the survey in this language."}
        back={{ href: "/admin/survey-translations", label: "Survey translations" }}
        actions={
          <ButtonLink href={`/admin/survey-preview?lang=${row.language}`} variant="secondary">
            Preview
          </ButtonLink>
        }
      />
      <TranslationForm id={row.id} survey={survey} translation={parseTranslation(row)} used={[]} />
    </div>
  );
}
