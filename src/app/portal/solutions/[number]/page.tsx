import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionGroup, BackButton, groupItem, MetaField, MetaSep, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalSolution } from "@/lib/portal-solution";
import { recordView } from "@/lib/solutions/service";
import { formatDateTime } from "@/lib/time";
import { HelpfulButtons } from "./helpful";
import { SolutionComments } from "@/components/solution-comments";
import { RichText } from "@/components/rich-text";

/**
 * A published article as the requester sees it: the text, its files, the vote and the comments
 * shown to requesters (plus their own). Never the internal comments, keywords, author, review
 * dates, status or visibility.
 */
export default async function PortalSolution({ params }: PageProps<"/portal/solutions/[number]">) {
  const user = await requireUser();
  // Phase 355: read through the function the printable copy reads through too.
  const found = await loadPortalSolution(user.id, (await params).number);
  if (!found) notFound();
  const { solution, reference, topicPath } = found;
  await recordView(solution.id);
  const vote = await db.solutionFeedback.findUnique({ where: { solutionId_userId: { solutionId: solution.id, userId: user.id } } });

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/portal/solutions" label="solutions" />
          <ActionGroup>
            <Link href="/portal/catalog" className={groupItem}>
              Raise a request
            </Link>
            {/* Phase 355: the printable copy, in a new tab as the console's Print opens its own. */}
            <Link href={`/print/portal/solutions/${solution.number}`} target="_blank" className={groupItem}>
              Print
            </Link>
          </ActionGroup>
        </>
      }
      icon={<ModuleIcon module="solution" size="lg" />}
      reference={reference}
      title={solution.title}
      meta={
        <>
          <MetaField label="Topic">{topicPath ?? "—"}</MetaField>
          <MetaSep />
          <MetaField label="Updated">{formatDateTime(solution.updatedAt)}</MetaField>
        </>
      }
      aside={
        <PropertiesPanel>
          <PropRow label="Solution ID">{reference}</PropRow>
          <PropRow label="Topic">{topicPath}</PropRow>
          <PropRow label="Updated">{formatDateTime(solution.updatedAt)}</PropRow>
          <PropRow label="Views">
            <span className="tabular-nums">{solution.views}</span>
          </PropRow>
        </PropertiesPanel>
      }
    >
      {/* Plain text only: never rendered as HTML. */}
      <RichText html={solution.contentHtml} text={solution.content} className="text-[0.8667rem] leading-relaxed text-sd-text" />
      {solution.attachments.length ? (
        <ul className="flex flex-wrap gap-2 text-[0.8rem]">
          {solution.attachments.map((a) => (
            <li key={a.id}>
              <a href={`/attachments/${a.id}`} className="rounded border border-sd-border bg-white px-2 py-0.5 text-indigo-700 hover:underline">
                {a.fileName}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <HelpfulButtons solutionId={solution.id} current={vote ? vote.helpful : null} totals={{ yes: solution.helpfulCount, no: solution.unhelpfulCount }} />
      <p className="text-[0.8667rem] text-sd-muted">
        Still stuck?{" "}
        <Link href="/portal/catalog" className="text-indigo-700 underline">
          Raise a request
        </Link>{" "}
        and we will help.
      </p>
      <div className="border-t border-sd-border pt-4">
        <SolutionComments solutionId={solution.id} user={user} where="portal" />
      </div>
    </RecordScreen>
  );
}
