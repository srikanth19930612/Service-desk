import { moneyFormatter } from "@/lib/money";
import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, PageHeader, Select, Textarea } from "@/components/ui";
import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/session";
import { impactAnalysis } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { delegatorsOf } from "@/lib/delegation";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { castVoteAction } from "../(console)/changes/actions";
import { decide } from "../(console)/requests/[number]/actions";

// Open to every signed-in user: approvers are often managers without console access.
export default async function MyApprovalsPage() {
  const user = await requireUser();
  const isTechnician = user.userType === "TECHNICIAN";
  // Approvals of people who delegated theirs to this person are shown too, marked as such.
  const delegators = await delegatorsOf(db, user.id);
  const approverIds = [user.id, ...delegators.map((d) => d.id)];
  const onBehalf = (approverId: string) => (approverId === user.id ? null : delegators.find((d) => d.id === approverId)?.name);
  const [settings, itsm, cabVotes, pending, portal, money] = await Promise.all([
    getSetting("requests"),
    getSetting("itsm"),
    db.cabVote.findMany({
      where: { approverId: { in: approverIds }, decision: "PENDING", round: { isCurrent: true, status: "PENDING", change: { isDeleted: false, stage: "cab" } } },
      orderBy: { round: { createdAt: "asc" } },
      include: {
        round: {
          include: {
            change: {
              include: {
                changeType: { select: { name: true } },
                risk: { select: { name: true } },
                requester: { select: { name: true } },
                owner: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    db.approval.findMany({
      where: { approverId: { in: approverIds }, status: "PENDING", stage: { isActive: true, request: { isDeleted: false } } },
      orderBy: { createdAt: "asc" },
      include: {
        stage: { include: { request: { include: { requester: { select: { name: true } }, priority: { select: { name: true } }, template: { select: { cost: true, costNote: true } } } } } },
      },
    }),
    getSetting("portal"),
    moneyFormatter(),
  ]);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Link href={isTechnician ? "/" : "/portal"} className="font-semibold text-indigo-700">
            SVNT Service Desk
          </Link>
          <UserMenu name={user.name} email={user.email} />
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <PageHeader title="My pending approvals" description={`${pending.length + cabVotes.length} waiting for your decision.`} />
        {pending.length + cabVotes.length === 0 ? <p className="text-sm text-slate-500">Nothing to approve right now.</p> : null}
        {cabVotes.map((v) => {
          const c = v.round.change;
          const title = `${itsm.changePrefix}${c.number} ${c.title}`;
          const plan = [
            ["Impact", c.impactDetails],
            ["Rollout plan", c.rolloutPlan],
            ["Backout plan", c.backoutPlan],
          ] as const;
          return (
            <Card key={v.id} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {isTechnician ? (
                  <Link href={`/changes/${c.number}?tab=cab`} className="font-medium text-indigo-700 hover:underline">
                    {title}
                  </Link>
                ) : (
                  <span className="font-medium">{title}</span>
                )}
                <span className="text-xs text-slate-500">
                  {onBehalf(v.approverId) ? `On behalf of ${onBehalf(v.approverId)} · ` : ""}CAB decision ({v.round.cabName}) · {c.changeType?.name ?? "Change"}
                  {c.risk ? ` · ${c.risk.name} risk` : ""} · owner {c.owner?.name ?? "not set"}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Scheduled {c.scheduledStart ? `${formatDateTime(c.scheduledStart)} – ${c.scheduledEnd ? formatDateTime(c.scheduledEnd) : "?"}` : "not yet"}
              </p>
              {c.description ? <p className="mt-2 line-clamp-6 text-sm whitespace-pre-wrap text-slate-600">{c.description}</p> : null}
              <CabImpact changeId={c.id} />
              <dl className="mt-2 space-y-1 text-sm">
                {plan
                  .filter(([, text]) => text)
                  .map(([label, text]) => (
                    <div key={label}>
                      <dt className="text-xs font-medium text-slate-500">{label}</dt>
                      <dd className="line-clamp-4 whitespace-pre-wrap text-slate-700">{text}</dd>
                    </div>
                  ))}
              </dl>
              <ActionForm action={castVoteAction.bind(null, v.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 sm:grid-cols-[12rem_1fr]">
                <Field label="Decision" name="decision" id={`decision-${v.id}`}>
                  <Select
                    name="decision"
                    id={`decision-${v.id}`}
                    options={[
                      { value: "APPROVED", label: "Approve" },
                      { value: "REJECTED", label: "Reject" },
                    ]}
                    defaultValue="APPROVED"
                  />
                </Field>
                <Field label="Comment" name="comment" id={`comment-${v.id}`} hint="Required when you reject.">
                  <Textarea name="comment" id={`comment-${v.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            </Card>
          );
        })}
        {pending.map((a) => {
          const r = a.stage.request;
          const title = `${formatRef(r, settings)} ${r.subject}`;
          return (
            <Card key={a.id} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {isTechnician ? (
                  <Link href={`/requests/${r.number}?tab=approvals`} className="font-medium text-indigo-700 hover:underline">
                    {title}
                  </Link>
                ) : (
                  <span className="font-medium">{title}</span>
                )}
                <span className="text-xs text-slate-500">
                  {onBehalf(a.approverId) ? `On behalf of ${onBehalf(a.approverId)} · ` : ""}Stage {a.stage.stage} · requested {formatDateTime(a.createdAt)} · raised by {r.requester.name}
                  {r.priority ? ` · ${r.priority.name} priority` : ""}
                </span>
              </div>
              {r.description ? <p className="mt-2 line-clamp-6 text-sm whitespace-pre-wrap text-slate-600">{r.description}</p> : null}
              {portal.showCostsToApprovers && r.template?.cost ? (
                <p className="mt-1 text-sm text-slate-700">
                  Cost: {money(r.template.cost)}
                  {r.template.costNote ? ` · ${r.template.costNote}` : ""}
                </p>
              ) : null}
              <ActionForm action={decide.bind(null, r.id, a.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 sm:grid-cols-[12rem_1fr]">
                <Field label="Decision" name="decision" id={`decision-${a.id}`}>
                  <Select
                    name="decision"
                    id={`decision-${a.id}`}
                    options={[
                      { value: "APPROVED", label: "Approve" },
                      { value: "REJECTED", label: "Reject" },
                    ]}
                    defaultValue="APPROVED"
                  />
                </Field>
                <Field label="Comment" name="comment" id={`comment-${a.id}`}>
                  <Textarea name="comment" id={`comment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            </Card>
          );
        })}
      </main>
    </div>
  );
}

/** CIs a change touches and what they affect. Names only, so CAB members without CMDB access can judge the risk. */
async function CabImpact({ changeId }: { changeId: string }) {
  const ids = (await db.changeCi.findMany({ where: { changeId, ci: { isDeleted: false } }, select: { ciId: true } })).map((r) => r.ciId);
  if (!ids.length) return null;
  const [cis, impact] = await Promise.all([db.ci.findMany({ where: { id: { in: ids } }, select: { name: true } }), impactAnalysis(ids, 6, 50)]);
  return (
    <div className="mt-2 text-sm" data-testid="cab-impact">
      <span className="text-xs font-medium text-slate-500">Touches: </span>
      {cis.map((c) => c.name).join(", ")}
      {impact.impacted.length ? (
        <>
          <br />
          <span className="text-xs font-medium text-slate-500">Could also affect: </span>
          {impact.impacted.map((i) => i.ci.name).join(", ")}
          {impact.truncated ? " and more" : ""}
        </>
      ) : null}
    </div>
  );
}
