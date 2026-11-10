import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { defaultSurvey } from "@/lib/survey-translation-store";
import { TranslationForm } from "../translation-form";

export default async function NewSurveyTranslationPage() {
  await requireAdmin("admin.portal");
  const [survey, used] = await Promise.all([defaultSurvey(), db.surveyTranslation.findMany({ select: { language: true } })]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="New survey translation"
        description="Fill in the texts in the new language. A box left blank shows the default text."
        back={{ href: "/admin/survey-translations", label: "Survey translations" }}
      />
      <TranslationForm id={null} survey={survey} translation={null} used={used.map((u) => u.language)} />
    </div>
  );
}
