import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { findSurvey } from "@/lib/requests/survey";
import { getSetting } from "@/lib/settings";
import { SurveyForm } from "./survey-form";

// Public page: reached from the emailed link, no sign-in needed. The token is the credential.
export default async function SurveyPage({ params }: PageProps<"/survey/[token]">) {
  const { token } = await params;
  const found = await findSurvey(token);
  const [survey, requests, { levels }] = await Promise.all([getSetting("survey"), getSetting("requests"), getSetting("surveyLevels")]);

  return (
    <main className="flex min-h-screen items-start justify-center px-4 py-12">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold">How did we do?</h1>
        {"error" in found ? (
          <p className="mt-4 text-sm text-slate-600">{found.error}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-500">
              {formatRef(found.survey.request, requests)} · {found.survey.request.subject}
            </p>
            <p className="mt-4 text-sm text-slate-700">{survey.intro}</p>
            <SurveyForm
              token={token}
              thanks={survey.thanks}
              levels={levels}
              questions={(await db.surveyQuestion.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })).map(
                (q) => ({ id: q.id, text: q.text, type: q.type }),
              )}
            />
          </>
        )}
      </div>
    </main>
  );
}
