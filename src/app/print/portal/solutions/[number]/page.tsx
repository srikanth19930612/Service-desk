import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { RichText } from "@/components/rich-text";
import { requireUser } from "@/lib/auth/session";
import { loadPortalSolutionPrint } from "@/lib/portal-solution";
import { formatDateTime } from "@/lib/time";

/**
 * Phase 355: a printable copy of an article for the person reading it in the portal (the
 * reference's print preview of a solution). It opens for exactly the people the portal's solution
 * page opens for, since both read through loadPortalSolution; anyone else gets a 404. It shows what
 * that page shows a requester, laid out for paper like the other print pages: no portal shell, no
 * vote, no comments, and nothing the desk keeps to itself. Opening it is not counted as a view.
 */
export default async function PrintPortalSolutionPage({ params }: PageProps<"/print/portal/solutions/[number]">) {
  const user = await requireUser();
  const s = await loadPortalSolutionPrint(user.id, (await params).number);
  if (!s) notFound();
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
          <p className="text-xs text-slate-500">{s.reference} · Solution</p>
          <h1 className="text-xl font-semibold">{s.title}</h1>
        </div>
        <PrintButton />
      </div>
      <dl className="mb-5 grid gap-x-6 sm:grid-cols-2">
        {row("Topic", s.topicPath)}
        {row("Updated", formatDateTime(s.updatedAt))}
      </dl>
      {/* Plain text only, as on the solution page. */}
      <RichText html={s.contentHtml} text={s.content} className="mb-5 leading-relaxed" />
      {s.fileNames.length ? (
        <section aria-labelledby="print-files" className="mb-5 break-inside-avoid">
          <h2 id="print-files" className="mb-1 font-semibold">
            Attachments
          </h2>
          {/* Names only: paper cannot follow a link. The files stay on the article's portal page. */}
          <ul className="list-disc pl-5">
            {s.fileNames.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-slate-400">Printed {formatDateTime(new Date())}</p>
    </main>
  );
}
