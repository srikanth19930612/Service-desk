import Link from "next/link";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import type { SurveyAnswer } from "@/lib/requests/survey";
import { getSetting } from "@/lib/settings";
import { daysAgo, formatDateTime } from "@/lib/time";

export default async function SurveyResultsPage() {
  await requireAdmin("admin.portal");
  const since = daysAgo(90);
  const [settings, sent, responses, avg] = await Promise.all([
    getSetting("requests"),
    db.surveyResponse.count({ where: { sentAt: { gte: since } } }),
    db.surveyResponse.findMany({
      where: { respondedAt: { not: null, gte: since } },
      orderBy: { respondedAt: "desc" },
      take: 200,
      include: { request: { select: { number: true, kind: true, subject: true, technician: { select: { name: true } } } } },
    }),
    db.surveyResponse.aggregate({ where: { respondedAt: { not: null, gte: since } }, _avg: { score: true } }),
  ]);
  const rate = sent ? Math.round((responses.length / sent) * 100) : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Survey results" description="Last 90 days." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Surveys sent</div>
          <div className="mt-1 text-3xl font-semibold tabular-nums">{sent}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Response rate</div>
          <div className="mt-1 text-3xl font-semibold tabular-nums">{rate}%</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Average score (1 to 5)</div>
          <div className="mt-1 text-3xl font-semibold tabular-nums">{avg._avg.score ? avg._avg.score.toFixed(2) : "—"}</div>
        </Card>
      </div>
      <Table head={["Answered", "Request", "Technician", "Score", "Answers", "Comment"]} empty="No responses yet.">
        {responses.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap">{formatDateTime(r.respondedAt)}</Td>
            <Td>
              <Link href={`/requests/${r.request.number}`} className="text-indigo-700 hover:underline">
                {formatRef(r.request, settings)}
              </Link>{" "}
              {r.request.subject}
            </Td>
            <Td>{r.request.technician?.name ?? "—"}</Td>
            <Td className="tabular-nums">{r.score ?? "—"}</Td>
            <Td className="text-xs text-slate-600">
              {((r.answers ?? []) as SurveyAnswer[]).map((a) => (
                <div key={a.questionId}>
                  {a.text}: <span className="font-medium">{a.label ?? a.value}</span>
                  {a.type === "RATING" && a.scale ? <span className="text-slate-400"> ({a.value} of {a.scale})</span> : null}
                </div>
              ))}
            </Td>
            <Td className="max-w-xs text-sm whitespace-pre-wrap">{r.comment ?? ""}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
