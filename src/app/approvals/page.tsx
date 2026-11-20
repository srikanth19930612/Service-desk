import { moneyFormatter } from "@/lib/money";
import { ApprovalInfo } from "@/components/approval-info";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ListScreen, ModuleIcon, rowTitleLink, ViewSelector } from "@/components/screens";
import { Card, Field, Input, Select, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { impactAnalysis } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { approvalScopeFor, delegatorsOf } from "@/lib/delegation";
import { pendingApprovalWhereIn, pendingCabVoteWhere } from "@/lib/my-approvals";
import { pendingProblemApprovalWhere, RULE_LABEL } from "@/lib/problems/approvals";
import { pendingSignOffs } from "@/lib/stage-roles";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { approveChangeStageAction, castVoteAction } from "../(console)/changes/actions";
import { approveReleaseStageAction } from "../(console)/releases/actions";
import { decideProblemApprovalAction } from "../(console)/problems/approval-actions";
import { decideReleaseApprovalAction } from "../(console)/releases/approval-actions";
import { decideChangeApprovalAction } from "../(console)/changes/approval-actions";
import { pendingChangeApprovalWhere } from "@/lib/changes/approvals";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { pendingReleaseApprovalWhere } from "@/lib/releases/approvals";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { decide, delegateApprovalAction, takeBackApprovalAction } from "../(console)/requests/[number]/actions";

// Open to every signed-in user: approvers are often managers without console access. The
// layout puts it in the console for technicians and in the portal for everyone else.
export default async function MyApprovalsPage() {
  const user = await requireUser();
  const isTechnician = user.userType === "TECHNICIAN";
  // Approvals of people who delegated theirs to this person are shown too, marked as such.
  const delegators = await delegatorsOf(db, user.id);
  const approverIds = [user.id, ...delegators.map((d) => d.id)];
  const onBehalf = (approverId: string) => (approverId === user.id ? null : delegators.find((d) => d.id === approverId)?.name);
  // Phase 261: request approvals in the person's scope (theirs, those they cover, those delegated to them).
  const scope = await approvalScopeFor(db, user.id);
  const [settings, itsm, cabVotes, pending, portal, money, delegation] = await Promise.all([
    getSetting("requests"),
    getSetting("itsm"),
    db.cabVote.findMany({
      where: pendingCabVoteWhere(approverIds),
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
      where: pendingApprovalWhereIn(scope),
      orderBy: { createdAt: "asc" },
      include: {
        approver: { select: { name: true } },
        delegatedTo: { select: { name: true } },
        stage: { include: { request: { include: { requester: { select: { name: true } }, priority: { select: { name: true } }, template: { select: { cost: true, costNote: true } } } } } },
      },
    }),
    getSetting("portal"),
    moneyFormatter(),
    getSetting("delegation"),
  ]);
  const adHoc = delegation.enabled && delegation.adHoc;
  // Change and release stages waiting for the person's sign-off (Setup > Change / Release roles),
  // and problem approval levels sent to them.
  const [signOffs, problemApprovals, releaseApprovals, changeApprovals] = await Promise.all([
    pendingSignOffs(user.id),
    db.problemApproval.findMany({
      where: pendingProblemApprovalWhere(approverIds),
      orderBy: { createdAt: "asc" },
      include: { level: { include: { problem: { select: { number: true, title: true, description: true, priority: { select: { name: true } } } }, createdBy: { select: { name: true } } } } },
    }),
    // Release stage approval levels sent to them (Phase 134).
    db.releaseApproval.findMany({
      where: pendingReleaseApprovalWhere(approverIds),
      orderBy: { createdAt: "asc" },
      include: { level: { include: { release: { select: { number: true, title: true, description: true, priority: { select: { name: true } } } }, createdBy: { select: { name: true } } } } },
    }),
    // Change stage approval levels sent to them (Phase 137).
    db.changeApproval.findMany({
      where: pendingChangeApprovalWhere(approverIds),
      orderBy: { createdAt: "asc" },
      include: { level: { include: { change: { select: { number: true, title: true, description: true, priority: { select: { name: true } } } }, createdBy: { select: { name: true } } } } },
    }),
  ]);
  const waiting = pending.length + cabVotes.length + signOffs.length + problemApprovals.length + releaseApprovals.length + changeApprovals.length;

  return (
    <ListScreen selector={<ViewSelector title="My pending approvals" label="Approval views" count={`${waiting} waiting for your decision`} />}>
      <div className="space-y-3.5 px-4 pb-6 md:px-6">
        {waiting === 0 ? <p className="text-[0.8667rem] text-sd-muted">Nothing to approve right now.</p> : null}
        {cabVotes.map((v) => {
          const c = v.round.change;
          const behalf = onBehalf(v.approverId);
          const plan = [
            ["Impact", c.impactDetails],
            ["Rollout plan", c.rolloutPlan],
            ["Backout plan", c.backoutPlan],
          ] as const;
          return (
            <Card key={v.id} className="p-4">
              <CardHead
                module="change"
                reference={`${itsm.changePrefix}${c.number}`}
                title={c.title}
                href={isTechnician ? `/changes/${c.number}?tab=cab` : null}
              />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  <span key="cab">CAB decision ({v.round.cabName})</span>,
                  <Fact key="type" label="Type" value={c.changeType?.name ?? "—"} />,
                  <Fact key="risk" label="Risk" value={c.risk?.name ?? "—"} />,
                  <Fact key="owner" label="Owner" value={c.owner?.name ?? "Not set"} />,
                  <Fact
                    key="scheduled"
                    label="Scheduled"
                    value={c.scheduledStart ? `${formatDateTime(c.scheduledStart)} – ${c.scheduledEnd ? formatDateTime(c.scheduledEnd) : "?"}` : "Not yet"}
                  />,
                ]}
              />
              {c.description ? <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-[0.8667rem] text-sd-text">{c.description}</p> : null}
              <CabImpact changeId={c.id} />
              <dl className="mt-2 space-y-1 text-[0.8667rem]">
                {plan
                  .filter(([, text]) => text)
                  .map(([label, text]) => (
                    <div key={label}>
                      <dt className="text-[0.8rem] font-medium text-sd-muted">{label}</dt>
                      <dd className="line-clamp-4 whitespace-pre-wrap text-sd-text">{text}</dd>
                    </div>
                  ))}
              </dl>
              <ActionForm action={castVoteAction.bind(null, v.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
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
        {signOffs.map((s) => (
          <Card key={`${s.module}-${s.id}`} className="p-4">
            <CardHead
              module={s.module === "CHANGE" ? "change" : "release"}
              reference={`${s.module === "CHANGE" ? itsm.changePrefix : itsm.releasePrefix}${s.number}`}
              title={s.title}
              href={isTechnician ? `/${s.module === "CHANGE" ? "changes" : "releases"}/${s.number}` : null}
            />
            <Facts items={[<span key="what">Sign-off of the {s.stageLabel} stage</span>]} />
            <ActionForm
              action={(s.module === "CHANGE" ? approveChangeStageAction : approveReleaseStageAction).bind(null, s.id)}
              submitLabel="Sign off stage"
              className="mt-3 grid gap-3"
            >
              <Field label="Comment" name="comment" id={`signoff-${s.id}`}>
                <Textarea name="comment" id={`signoff-${s.id}`} rows={2} />
              </Field>
            </ActionForm>
          </Card>
        ))}
        {changeApprovals.map((a) => {
          const c = a.level.change;
          const behalf = onBehalf(a.approverId);
          return (
            <Card key={a.id} className="p-4">
              <CardHead module="change" reference={`${itsm.changePrefix}${c.number}`} title={c.title} href={isTechnician ? `/changes/${c.number}?tab=stages` : null} />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  <Fact key="stage" label="Stage" value={CHANGE_STAGE_LABEL[a.level.stage] ?? a.level.stage} />,
                  <Fact key="level" label="Level" value={`${a.level.position}: ${a.level.name}`} />,
                  <Fact key="rule" label="Rule" value={RULE_LABEL[a.level.rule]} />,
                  <Fact key="sent" label="Sent" value={a.level.sentAt ? formatDateTime(a.level.sentAt) : "-"} />,
                  a.level.createdBy ? <Fact key="by" label="Asked by" value={a.level.createdBy.name} /> : null,
                  c.priority ? <Fact key="priority" label="Priority" value={c.priority.name} /> : null,
                ]}
              />
              {c.description ? <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-[0.8667rem] text-sd-text">{c.description}</p> : null}
              <ActionForm action={decideChangeApprovalAction.bind(null, a.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
                <Field label="Decision" name="decision" id={`cdecision-${a.id}`}>
                  <Select
                    name="decision"
                    id={`cdecision-${a.id}`}
                    options={[
                      { value: "APPROVED", label: "Approve" },
                      { value: "REJECTED", label: "Reject" },
                    ]}
                    defaultValue="APPROVED"
                  />
                </Field>
                <Field label="Comment" name="comment" id={`ccomment-${a.id}`}>
                  <Textarea name="comment" id={`ccomment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            </Card>
          );
        })}
        {releaseApprovals.map((a) => {
          const r = a.level.release;
          const behalf = onBehalf(a.approverId);
          return (
            <Card key={a.id} className="p-4">
              <CardHead module="release" reference={`${itsm.releasePrefix}${r.number}`} title={r.title} href={isTechnician ? `/releases/${r.number}?tab=stages` : null} />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  <Fact key="stage" label="Stage" value={RELEASE_STAGE_LABEL[a.level.stage] ?? a.level.stage} />,
                  <Fact key="level" label="Level" value={`${a.level.position}: ${a.level.name}`} />,
                  <Fact key="rule" label="Rule" value={RULE_LABEL[a.level.rule]} />,
                  <Fact key="sent" label="Sent" value={a.level.sentAt ? formatDateTime(a.level.sentAt) : "-"} />,
                  a.level.createdBy ? <Fact key="by" label="Asked by" value={a.level.createdBy.name} /> : null,
                  r.priority ? <Fact key="priority" label="Priority" value={r.priority.name} /> : null,
                ]}
              />
              {r.description ? <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-[0.8667rem] text-sd-text">{r.description}</p> : null}
              <ActionForm action={decideReleaseApprovalAction.bind(null, a.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
                <Field label="Decision" name="decision" id={`rdecision-${a.id}`}>
                  <Select
                    name="decision"
                    id={`rdecision-${a.id}`}
                    options={[
                      { value: "APPROVED", label: "Approve" },
                      { value: "REJECTED", label: "Reject" },
                    ]}
                    defaultValue="APPROVED"
                  />
                </Field>
                <Field label="Comment" name="comment" id={`rcomment-${a.id}`}>
                  <Textarea name="comment" id={`rcomment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            </Card>
          );
        })}
        {problemApprovals.map((a) => {
          const p = a.level.problem;
          const behalf = onBehalf(a.approverId);
          return (
            <Card key={a.id} className="p-4">
              <CardHead module="problem" reference={`${itsm.problemPrefix}${p.number}`} title={p.title} href={isTechnician ? `/problems/${p.number}?tab=approvals` : null} />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  <Fact key="level" label="Level" value={`${a.level.position}: ${a.level.name}`} />,
                  <Fact key="rule" label="Rule" value={RULE_LABEL[a.level.rule]} />,
                  <Fact key="sent" label="Sent" value={a.level.sentAt ? formatDateTime(a.level.sentAt) : "-"} />,
                  a.level.createdBy ? <Fact key="by" label="Asked by" value={a.level.createdBy.name} /> : null,
                  p.priority ? <Fact key="priority" label="Priority" value={p.priority.name} /> : null,
                ]}
              />
              {p.description ? <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-[0.8667rem] text-sd-text">{p.description}</p> : null}
              <ActionForm action={decideProblemApprovalAction.bind(null, a.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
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
        {pending.map((a) => {
          const r = a.stage.request;
          // Phase 261: delegated to this person ad hoc, it is on the approver's behalf.
          const behalf = a.delegatedToId === user.id && a.approverId !== user.id ? a.approver.name : onBehalf(a.approverId);
          const mine = a.approverId === user.id;
          return (
            <Card key={a.id} className="p-4">
              <CardHead
                module={r.kind === "INCIDENT" ? "incident" : "service"}
                reference={formatRef(r, settings)}
                title={r.subject}
                href={isTechnician ? `/requests/${r.number}?tab=approvals` : null}
              />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  mine && a.delegatedTo ? <Fact key="delegated" label="Delegated to" value={a.delegatedTo.name} /> : null,
                  <Fact key="stage" label="Stage" value={a.stage.stage} />,
                  <Fact key="requested" label="Requested" value={formatDateTime(a.createdAt)} />,
                  <Fact key="raised" label="Raised by" value={r.requester.name} />,
                  r.priority ? <Fact key="priority" label="Priority" value={r.priority.name} /> : null,
                ]}
              />
              {r.description ? <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-[0.8667rem] text-sd-text">{r.description}</p> : null}
              {portal.showCostsToApprovers && r.template?.cost ? (
                <p className="mt-1 text-[0.8667rem] text-sd-text">
                  Cost: {money(r.template.cost)}
                  {r.template.costNote ? ` · ${r.template.costNote}` : ""}
                </p>
              ) : null}
              <ApprovalInfo approval={a} waiting />
              <ActionForm action={decide.bind(null, r.id, a.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
                <Field label="Decision" name="decision" id={`decision-${a.id}`}>
                  <Select
                    name="decision"
                    id={`decision-${a.id}`}
                    options={[
                      { value: "APPROVED", label: "Approve" },
                      { value: "REJECTED", label: "Reject" },
                      { value: "NEED_INFO", label: "Need more info" },
                    ]}
                    defaultValue="APPROVED"
                  />
                </Field>
                <Field label="Comment" name="comment" id={`comment-${a.id}`}>
                  <Textarea name="comment" id={`comment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
              {/* Phase 261: the approver hands this one approval to someone, or takes it back. */}
              {mine && a.delegatedToId ? (
                <div className="mt-2">
                  <ConfirmButton action={takeBackApprovalAction.bind(null, r.id, a.id)} label="Take back" variant="ghost" />
                </div>
              ) : null}
              {mine && adHoc && !a.delegatedToId ? (
                <ActionForm action={delegateApprovalAction.bind(null, r.id, a.id)} submitLabel="Delegate" className="mt-2 grid max-w-lg gap-2">
                  <Field label="Delegate this approval to (email)" name="delegateEmail" id={`delegate-${a.id}`}>
                    <Input name="delegateEmail" id={`delegate-${a.id}`} type="email" autoComplete="off" />
                    <FieldError name="delegateEmail" />
                  </Field>
                </ActionForm>
              ) : null}
            </Card>
          );
        })}
      </div>
    </ListScreen>
  );
}

/**
 * The card's first line: the module icon, the reference and the title. Technicians get a link
 * to the record; requester approvers do not, since the portal only opens their own requests.
 */
function CardHead({ module, reference, title, href }: { module: "change" | "release" | "problem" | "incident" | "service"; reference: string; title: string; href: string | null }) {
  return (
    <div className="flex flex-wrap items-start gap-2 text-[0.9333rem]">
      <span className="mt-px flex shrink-0">
        <ModuleIcon module={module} />
      </span>
      <span className="whitespace-nowrap text-sd-label">{reference}</span>
      {href ? (
        <Link href={href} className={rowTitleLink}>
          {title}
        </Link>
      ) : (
        <span className="text-sd-title">{title}</span>
      )}
    </div>
  );
}

/** "Label : value", as the list rows show their facts. */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span>
      {label} : <span className="text-sd-text">{value}</span>
    </span>
  );
}

/** The 12px facts line under the title, separated by bars. Empty items are left out. */
function Facts({ items }: { items: ReactNode[] }) {
  const shown = items.filter(Boolean);
  return (
    <div className="mt-1 text-[0.8rem] text-sd-muted">
      {shown.map((item, i) => (
        <Fragment key={i}>
          {i > 0 ? (
            <span aria-hidden className="mx-1.5 text-sd-input">
              |
            </span>
          ) : null}
          {item}
        </Fragment>
      ))}
    </div>
  );
}

/** CIs a change touches and what they affect. Names only, so CAB members without CMDB access can judge the risk. */
async function CabImpact({ changeId }: { changeId: string }) {
  const ids = (await db.changeCi.findMany({ where: { changeId, ci: { isDeleted: false } }, select: { ciId: true } })).map((r) => r.ciId);
  if (!ids.length) return null;
  const [cis, impact] = await Promise.all([db.ci.findMany({ where: { id: { in: ids } }, select: { name: true } }), impactAnalysis(ids, 6, 50)]);
  return (
    <div className="mt-2 text-[0.8667rem] text-sd-text" data-testid="cab-impact">
      <span className="text-[0.8rem] font-medium text-sd-muted">Touches: </span>
      {cis.map((c) => c.name).join(", ")}
      {impact.impacted.length ? (
        <>
          <br />
          <span className="text-[0.8rem] font-medium text-sd-muted">Could also affect: </span>
          {impact.impacted.map((i) => i.ci.name).join(", ")}
          {impact.truncated ? " and more" : ""}
        </>
      ) : null}
    </div>
  );
}
