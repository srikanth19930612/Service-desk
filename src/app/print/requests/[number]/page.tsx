import { notFound, redirect } from "next/navigation";
import { markMentionsHtml, plainMentions } from "@/lib/requests/mentions";
import { RichText } from "@/components/rich-text";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { recordNumber } from "@/lib/record-number";

/** A printable request: the same access as the request page, laid out for paper. */
export default async function PrintRequestPage({ params }: PageProps<"/print/requests/[number]">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const number = recordNumber((await params).number) ?? 0;
  const scope = requestWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const r = await db.request.findFirst({
    where: { AND: [scope, { number }] },
    include: {
      requester: { select: { name: true, email: true } },
      technician: { select: { name: true } },
      group: { select: { name: true } },
      status: { select: { name: true } },
      priority: { select: { name: true } },
      category: { select: { name: true } },
      site: { select: { name: true, timeZone: true } },
      comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
      tasks: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!r) notFound();
  const settings = await getSetting("requests");
  const tz = r.site?.timeZone ?? undefined;
  const row = (label: string, value: string | null | undefined) => (
    <div className="flex gap-2 py-0.5">
      <dt className="w-36 shrink-0 text-slate-500">{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );

  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-sm text-slate-900 print:p-0">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {formatRef(r, settings)} · {r.kind === "INCIDENT" ? "Incident" : "Service request"}
          </p>
          <h1 className="text-xl font-semibold">{r.subject}</h1>
        </div>
        <PrintButton />
      </div>
      <dl className="mb-5 grid gap-x-6 sm:grid-cols-2">
        {row("Requester", `${r.requester.name} (${r.requester.email})`)}
        {row("Raised", formatDateTime(r.createdAt, tz))}
        {row("Status", r.status.name)}
        {row("Priority", r.priority?.name)}
        {row("Technician", r.technician?.name)}
        {row("Group", r.group?.name)}
        {row("Category", r.category?.name)}
        {row("Site", r.site?.name)}
        {row("Due by", r.resolutionDueAt ? formatDateTime(r.resolutionDueAt, tz) : null)}
      </dl>
      <h2 className="mb-1 font-semibold">Description</h2>
      {r.description ? <RichText html={r.descriptionHtml} text={r.description} className="mb-5" /> : <p className="mb-5">—</p>}
      {r.resolution ? (
        <>
          <h2 className="mb-1 font-semibold">Resolution</h2>
          <RichText html={r.resolutionHtml} text={r.resolution} className="mb-5" />
        </>
      ) : null}
      {r.tasks.length ? (
        <>
          <h2 className="mb-1 font-semibold">Tasks</h2>
          <ul className="mb-5 list-disc pl-5">
            {r.tasks.map((t) => (
              <li key={t.id}>
                {t.title} <span className="text-slate-500">({t.status.replace("_", " ").toLowerCase()})</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h2 className="mb-1 font-semibold">Conversation</h2>
      {r.comments.length === 0 ? <p className="text-slate-500">No conversation yet.</p> : null}
      <ol className="space-y-3">
        {r.comments.map((c) => (
          <li key={c.id} className="break-inside-avoid border-l-2 border-slate-200 pl-3">
            <p className="text-xs text-slate-500">
              {c.author?.name ?? c.authorEmail ?? "Unknown"} · {formatDateTime(c.createdAt, tz)} ·{" "}
              {c.kind === "NOTE" ? (c.isPublic ? "public note" : "internal note") : c.kind === "REPLY" ? "reply" : "from requester"}
            </p>
            {c.bodyHtml ? <RichText html={c.bodyHtml} pictures decorate={(h) => markMentionsHtml(h, new Set())} /> : <p className="whitespace-pre-wrap">{plainMentions(c.body)}</p>}
          </li>
        ))}
      </ol>
      <p className="mt-6 text-xs text-slate-400">Printed {formatDateTime(new Date(), tz)} by {user.name}.</p>
    </main>
  );
}
