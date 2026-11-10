import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { recordNumber } from "@/lib/record-number";

/** A printable problem: the same access as the problem page, laid out for paper. */
export default async function PrintProblemPage({ params }: PageProps<"/print/problems/[number]">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const number = recordNumber((await params).number) ?? 0;
  const scope = problemWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const p = await db.problem.findFirst({
    where: { AND: [scope, { number }] },
    include: {
      reportedBy: { select: { name: true } },
      technician: { select: { name: true } },
      group: { select: { name: true } },
      priority: { select: { name: true } },
      impact: { select: { name: true } },
      urgency: { select: { name: true } },
      category: { select: { name: true } },
      site: { select: { name: true } },
      closureCode: { select: { name: true } },
    },
  });
  if (!p) notFound();
  // Linked requests the viewer may see (the problem page applies the same rule).
  const requestScope = requestWhereFor(user, "view");
  const [itsm, settings, requests] = await Promise.all([
    getSetting("itsm"),
    getSetting("requests"),
    requestScope ? db.request.findMany({ where: { AND: [requestScope, { problemId: p.id }] }, orderBy: { number: "asc" }, select: { id: true, number: true, kind: true, subject: true } }) : [],
  ]);
  const row = (label: string, value: string | null | undefined) => (
    <div className="flex gap-2 py-0.5">
      <dt className="w-36 shrink-0 text-slate-500">{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
  const section = (title: string, text: string | null) =>
    text ? (
      <>
        <h2 className="mb-1 font-semibold">{title}</h2>
        <p className="mb-5 whitespace-pre-wrap">{text}</p>
      </>
    ) : null;

  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-sm text-slate-900 print:p-0">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {itsm.problemPrefix}
            {p.number} · Problem{p.knownError ? " · known error" : ""}
          </p>
          <h1 className="text-xl font-semibold">{p.title}</h1>
        </div>
        <PrintButton />
      </div>
      <dl className="mb-5 grid gap-x-6 sm:grid-cols-2">
        {row("Reported by", p.reportedBy?.name)}
        {row("Reported", formatDateTime(p.createdAt))}
        {row("Status", PROBLEM_STATUS_LABEL[p.status].label)}
        {row("Priority", p.priority?.name)}
        {row("Impact", p.impact?.name)}
        {row("Urgency", p.urgency?.name)}
        {row("Technician", p.technician?.name)}
        {row("Group", p.group?.name)}
        {row("Category", p.category?.name)}
        {row("Site", p.site?.name)}
        {row("Due by", p.dueAt ? formatDateTime(p.dueAt) : null)}
        {row("Closure code", p.closureCode?.name)}
      </dl>
      {section("Description", p.description || "—")}
      {section("Services affected", p.servicesAffected)}
      {section("Impact details", p.impactDetails)}
      {section("Symptoms", p.symptoms)}
      {section("Root cause", p.rootCause)}
      {section("Workaround", p.workaround)}
      {section("Resolution", p.resolution)}
      {requests.length ? (
        <>
          <h2 className="mb-1 font-semibold">Linked requests</h2>
          <ul className="mb-5 list-disc pl-5">
            {requests.map((r) => (
              <li key={r.id}>
                {formatRef(r, settings)} {r.subject}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="text-xs text-slate-400">Printed {formatDateTime(new Date())}</p>
    </main>
  );
}
