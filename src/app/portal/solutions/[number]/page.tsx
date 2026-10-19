import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalProfile } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { isPortalVisible, recordView } from "@/lib/solutions/service";
import { formatDateTime } from "@/lib/time";
import { HelpfulButtons } from "./helpful";

export default async function PortalSolution({ params }: PageProps<"/portal/solutions/[number]">) {
  const user = await requireUser();
  if (!(await getSetting("solutions")).portalSearch) notFound();
  const number = Number((await params).number);
  const solution = Number.isInteger(number) ? await db.solution.findUnique({ where: { number }, include: { attachments: true } }) : null;
  if (!solution || !isPortalVisible(solution, (await loadPortalProfile(user.id)).userGroupIds)) notFound();
  await recordView(solution.id);
  const vote = await db.solutionFeedback.findUnique({ where: { solutionId_userId: { solutionId: solution.id, userId: user.id } } });

  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/portal/solutions" className="text-sm text-indigo-700 hover:underline">
        ← Knowledge base
      </Link>
      <h1 className="text-xl font-semibold">{solution.title}</h1>
      <p className="text-xs text-slate-500">Updated {formatDateTime(solution.updatedAt)}</p>
      <Card className="p-5">
        <div className="text-sm leading-relaxed whitespace-pre-wrap">{solution.content}</div>
        {solution.attachments.length ? (
          <ul className="mt-4 flex flex-wrap gap-2 text-xs">
            {solution.attachments.map((a) => (
              <li key={a.id}>
                <a href={`/attachments/${a.id}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-indigo-700 hover:underline">
                  {a.fileName}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
      <HelpfulButtons solutionId={solution.id} current={vote ? vote.helpful : null} />
      <p className="text-sm text-slate-600">
        Still stuck?{" "}
        <Link href="/portal/catalog" className="text-indigo-700 underline">
          Raise a request
        </Link>{" "}
        and we will help.
      </p>
    </div>
  );
}
