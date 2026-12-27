import { formatMoney, moneyFormatter } from "@/lib/money";
import { ApprovalInfo } from "@/components/approval-info";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ListScreen, ModuleIcon, rowTitleLink, ViewSelector } from "@/components/screens";
import { ButtonLink, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { impactAnalysis } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { LevelKind } from "@/lib/approval-level-delegation";
import { approvalScopeFor, approverIdsFor, delegatedByScope, delegatorsOf } from "@/lib/delegation";
import { pendingApprovalWhereIn, pendingCabVoteWhere } from "@/lib/my-approvals";
import { pendingProblemApprovalWhereIn, RULE_LABEL } from "@/lib/problems/approvals";
import { pendingPurchases } from "@/lib/purchases/pending";
import { purchaseRef } from "@/lib/purchases/service";
import { pendingSignOffs } from "@/lib/stage-roles";
import { formatRef } from "@/lib/requests/ref";
import { EMAIL_RECORD_LABEL, focusApprovals, focusOn, focusSignOffs, parseRecordFocus, sectionOrder } from "@/lib/requests/approval-links";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { approveChangeStageAction, castVoteAction } from "../(console)/changes/actions";
import { approveReleaseStageAction } from "../(console)/releases/actions";
import { decideProblemApprovalAction } from "../(console)/problems/approval-actions";
import { decideReleaseApprovalAction } from "../(console)/releases/approval-actions";
import { decideChangeApprovalAction } from "../(console)/changes/approval-actions";
import { pendingChangeApprovalWhereIn } from "@/lib/changes/approvals";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { pendingReleaseApprovalWhereIn } from "@/lib/releases/approvals";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { decide, delegateApprovalAction, takeBackApprovalAction } from "../(console)/requests/[number]/actions";
import { delegateLevelApprovalAction, takeBackLevelApprovalAction } from "./delegation-actions";

// Open to every signed-in user: approvers are often managers without console access. The
// layout puts it in the console for technicians and in the portal for everyone else.
export default async function MyApprovalsPage({ searchParams }: PageProps<"/approvals">) {
  const user = await requireUser();
  // Phase 343: opened from an approval email's Approve or Reject button. Opening it decides nothing.
  // Phase 348: from a problem, change or release approval email too.
  const emailFocus = parseRecordFocus(await searchParams);
  const isTechnician = user.userType === "TECHNICIAN";
  // Approvals of people who delegated theirs to this person are shown too, marked as such.
  const delegators = await delegatorsOf(db, user.id);
  const onBehalf = (approverId: string) => (approverId === user.id ? null : delegators.find((d) => d.id === approverId)?.name);
  // Phase 261-262: approvals in the person's scope (theirs, those they cover, those delegated to them
  // ad hoc). CAB votes go by the same people as the count (approverIdsFor), so the person's own wait
  // while someone covers them and "original approver may act" is off.
  const scope = await approvalScopeFor(db, user.id);
  const approverIds = await approverIdsFor(db, user.id);
  /** On whose behalf this person decides it: ad hoc for the approver, or for someone they cover. */
  const behalfOf = (a: { approverId: string; delegatedToId: string | null; approver: { name: string } }) =>
    a.delegatedToId === user.id && a.approverId !== user.id ? a.approver.name : onBehalf(a.approverId);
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
  // Phase 505: and purchase orders whose current step is theirs, decided on the order's own page.
  const purchases = await Promise.all((await pendingPurchases(user.id)).map(async (p) => ({ ...p, reference: await purchaseRef(p.number) })));
  const [signOffs, problemApprovals, releaseApprovals, changeApprovals] = await Promise.all([
    pendingSignOffs(user.id),
    db.problemApproval.findMany({
      where: pendingProblemApprovalWhereIn(scope),
      orderBy: { createdAt: "asc" },
      include: {
        ...whoInclude,
        level: { include: { problem: { select: { number: true, title: true, description: true, priority: { select: { name: true } } } }, createdBy: { select: { name: true } } } },
      },
    }),
    // Release stage approval levels sent to them (Phase 134).
    db.releaseApproval.findMany({
      where: pendingReleaseApprovalWhereIn(scope),
      orderBy: { createdAt: "asc" },
      include: {
        ...whoInclude,
        level: { include: { release: { select: { number: true, title: true, description: true, priority: { select: { name: true } } } }, createdBy: { select: { name: true } } } },
      },
    }),
    // Change stage approval levels sent to them (Phase 137).
    db.changeApproval.findMany({
      where: pendingChangeApprovalWhereIn(scope),
      orderBy: { createdAt: "asc" },
      include: {
        ...whoInclude,
        level: { include: { change: { select: { number: true, title: true, description: true, priority: { select: { name: true } } } }, createdBy: { select: { name: true } } } },
      },
    }),
  ]);
  /** Phase 262: who has a delegated problem, change or release approval, for its approver. */
  const delegatedTo = (a: { approverId: string; delegatedTo: { name: string } | null }) =>
    a.approverId === user.id && a.delegatedTo ? <Fact key="delegated" label="Delegated to" value={a.delegatedTo.name} /> : null;
  const waiting = pending.length + cabVotes.length + signOffs.length + problemApprovals.length + releaseApprovals.length + changeApprovals.length + purchases.length;
  const shown = new Set([...pending, ...problemApprovals, ...releaseApprovals, ...changeApprovals].map((a) => a.id));
  const handed = (await handedOn(user.id, { ...settings, ...itsm }, isTechnician)).filter((h) => !shown.has(h.id));
  // Only the person's own pending approvals are looked at: a number that is not among them says nothing
  // about that record. Phase 348: problems, changes and releases too, each matched by its own kind.
  const { list: requestApprovals, focused } = focusApprovals(pending, emailFocus);
  const changeFocus = focusOn(changeApprovals, emailFocus, "change", (a) => a.level.change.number);
  const releaseFocus = focusOn(releaseApprovals, emailFocus, "release", (a) => a.level.release.number);
  const problemFocus = focusOn(problemApprovals, emailFocus, "problem", (a) => a.level.problem.number);
  // Phase 349: a change's CAB vote and a change's or release's stage sign-off, from the buttons in their mails.
  const cabFocus = focusOn(cabVotes, emailFocus, "change", (v) => v.round.change.number);
  const signOffFocus = focusSignOffs(signOffs, emailFocus);
  const prefix = { change: itsm.changePrefix, release: itsm.releasePrefix, problem: itsm.problemPrefix };
  /** Focused cards decided with Submit decision (approvals and votes), and focused sign-offs. */
  const decisionHits = changeFocus.focused.size + releaseFocus.focused.size + problemFocus.focused.size + cabFocus.focused.size;
  const signOffHits = signOffFocus.focused.size;
  const focusedRef = !emailFocus
    ? null
    : emailFocus.kind === "request"
      ? requestApprovals[0] && focused.has(requestApprovals[0])
        ? formatRef(requestApprovals[0].stage.request, settings)
        : null
      : decisionHits + signOffHits
        ? `${prefix[emailFocus.kind]}${emailFocus.number}`
        : null;
  // A sign-off has no decision to choose: the email's decision is named only when something focused takes one.
  const takesDecision = emailFocus?.kind === "request" || decisionHits > 0;
  const verb = !takesDecision ? "" : emailFocus?.decision === "APPROVED" ? " to approve it" : emailFocus?.decision === "REJECTED" ? " to reject it" : "";
  const press = takesDecision ? (signOffHits ? "Submit decision, or Sign off stage for its stage sign-off" : "Submit decision") : "Sign off stage";
  /** The decision a card starts with: the email's on the focused card, else Approve. */
  const startWith = (fromEmail: boolean) => (fromEmail && emailFocus?.decision) || "APPROVED";
  const ring = (fromEmail: boolean) => (fromEmail ? "p-4 ring-2 ring-indigo-400" : "p-4");

  const sections = {
    cab: cabFocus.list.map((v) => {
          const c = v.round.change;
          const behalf = onBehalf(v.approverId);
          const fromEmail = cabFocus.focused.has(v);
          const plan = [
            ["Impact", c.impactDetails],
            ["Rollout plan", c.rolloutPlan],
            ["Backout plan", c.backoutPlan],
          ] as const;
          return (
            <Card key={v.id} className={ring(fromEmail)} data-from-email={fromEmail ? "" : undefined}>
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
                    defaultValue={startWith(fromEmail)}
                  />
                </Field>
                <Field label="Comment" name="comment" id={`comment-${v.id}`} hint="Required when you reject.">
                  <Textarea name="comment" id={`comment-${v.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            </Card>
          );
        }),
    signOffs: signOffFocus.list.map((s) => (
          <Card key={`${s.module}-${s.id}`} className={ring(signOffFocus.focused.has(s))} data-from-email={signOffFocus.focused.has(s) ? "" : undefined}>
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
        )),
    change: changeFocus.list.map((a) => {
          const c = a.level.change;
          const behalf = behalfOf(a);
          const fromEmail = changeFocus.focused.has(a);
          return (
            <Card key={a.id} className={ring(fromEmail)} data-from-email={fromEmail ? "" : undefined}>
              <CardHead module="change" reference={`${itsm.changePrefix}${c.number}`} title={c.title} href={isTechnician ? `/changes/${c.number}?tab=stages` : null} />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  delegatedTo(a),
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
                    defaultValue={startWith(fromEmail)}
                  />
                </Field>
                <Field label="Comment" name="comment" id={`ccomment-${a.id}`}>
                  <Textarea name="comment" id={`ccomment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
              <LevelDelegation kind="change" approval={a} userId={user.id} adHoc={adHoc} />
            </Card>
          );
        }),
    release: releaseFocus.list.map((a) => {
          const r = a.level.release;
          const behalf = behalfOf(a);
          const fromEmail = releaseFocus.focused.has(a);
          return (
            <Card key={a.id} className={ring(fromEmail)} data-from-email={fromEmail ? "" : undefined}>
              <CardHead module="release" reference={`${itsm.releasePrefix}${r.number}`} title={r.title} href={isTechnician ? `/releases/${r.number}?tab=stages` : null} />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  delegatedTo(a),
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
                    defaultValue={startWith(fromEmail)}
                  />
                </Field>
                <Field label="Comment" name="comment" id={`rcomment-${a.id}`}>
                  <Textarea name="comment" id={`rcomment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
              <LevelDelegation kind="release" approval={a} userId={user.id} adHoc={adHoc} />
            </Card>
          );
        }),
    problem: problemFocus.list.map((a) => {
          const p = a.level.problem;
          const behalf = behalfOf(a);
          const fromEmail = problemFocus.focused.has(a);
          return (
            <Card key={a.id} className={ring(fromEmail)} data-from-email={fromEmail ? "" : undefined}>
              <CardHead module="problem" reference={`${itsm.problemPrefix}${p.number}`} title={p.title} href={isTechnician ? `/problems/${p.number}?tab=approvals` : null} />
              <Facts
                items={[
                  behalf ? <Fact key="behalf" label="On behalf of" value={behalf} /> : null,
                  delegatedTo(a),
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
                    defaultValue={startWith(fromEmail)}
                  />
                </Field>
                <Field label="Comment" name="comment" id={`comment-${a.id}`}>
                  <Textarea name="comment" id={`comment-${a.id}`} rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
              <LevelDelegation kind="problem" approval={a} userId={user.id} adHoc={adHoc} />
            </Card>
          );
        }),
    request: requestApprovals.map((a) => {
          const r = a.stage.request;
          // Phase 261: delegated to this person ad hoc, it is on the approver's behalf.
          const behalf = a.delegatedToId === user.id && a.approverId !== user.id ? a.approver.name : onBehalf(a.approverId);
          const mine = a.approverId === user.id;
          const fromEmail = focused.has(a);
          return (
            <Card key={a.id} className={ring(fromEmail)} data-from-email={fromEmail ? "" : undefined}>
              <CardHead
                module={r.kind === "INCIDENT" ? "incident" : "service"}
                reference={formatRef(r, settings)}
                title={r.subject}
                // Phase 339: a requester approver opens the request in the portal (the reference's "View details").
                href={isTechnician ? `/requests/${r.number}?tab=approvals` : `/portal/requests/${r.number}?tab=approvals`}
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
                    defaultValue={startWith(fromEmail)}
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
        }),
  };
  // Sections holding a card the email focused come first, so that card is right under the status line
  // (Phase 349); with none, the kind the email was about comes first (Phase 348).
  const order: (keyof typeof sections)[] = ["cab", "signOffs", "change", "release", "problem", "request"];
  const hits: Record<keyof typeof sections, number> = { cab: cabFocus.focused.size, signOffs: signOffHits, change: changeFocus.focused.size, release: releaseFocus.focused.size, problem: problemFocus.focused.size, request: focused.size };
  const ordered = sectionOrder(order, new Set(order.filter((k) => hits[k] > 0)), emailFocus?.kind ?? null);

  return (
    <ListScreen selector={<ViewSelector title="My pending approvals" label="Approval views" count={`${waiting} waiting for your decision`} />}>
      <div className="space-y-3.5 px-4 pb-6 md:px-6">
        {emailFocus ? (
          <p role="status" className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-[0.8667rem] text-sd-text">
            {focusedRef
              ? `You opened ${focusedRef} from your email${verb}. Check it below and press ${press}; nothing is recorded until you do.`
              : `${EMAIL_RECORD_LABEL[emailFocus.kind]} ${emailFocus.number} has nothing waiting for your decision. It may already be decided, or the approval was not sent to you.`}
          </p>
        ) : null}
        {waiting === 0 ? <p className="text-[0.8667rem] text-sd-muted">Nothing to approve right now.</p> : null}
        {ordered.map((k) => (
          <Fragment key={k}>{sections[k]}</Fragment>
        ))}
        {purchases.map((p) => (
          <Card key={p.id} className="p-4" data-purchase-approval>
            <CardHead module="purchase" reference={p.reference} title={p.title} href={`/purchases/${p.id}`} />
            <Facts
              items={[
                <span key="what">Purchase order</span>,
                <Fact key="step" label="Step" value={p.step} />,
                <Fact key="total" label="Total" value={formatMoney(p.total, p.currency)} />,
                <Fact key="by" label="Asked by" value={p.requestedBy} />,
                <Fact key="raised" label="Raised" value={formatDateTime(p.createdAt)} />,
              ]}
            />
            <div className="mt-3">
              <ButtonLink href={`/purchases/${p.id}`} variant="secondary">
                Open the order to decide
              </ButtonLink>
            </div>
          </Card>
        ))}
        {handed.length ? (
          <section aria-label="Your delegated approvals" className="space-y-3.5">
            <h2 className="pt-2 text-[0.8667rem] font-semibold text-sd-title">Your delegated approvals</h2>
            {handed.map((h) => (
              <Card key={h.id} className="p-4">
                <CardHead module={h.module} reference={h.reference} title={h.title} href={h.href} />
                <Facts items={[<Fact key="to" label="Delegated to" value={h.to} />]} />
                <div className="mt-2">
                  <ConfirmButton action={h.takeBack} label="Take back" variant="ghost" />
                </div>
              </Card>
            ))}
          </section>
        ) : null}
      </div>
    </ListScreen>
  );
}

/** The approver's and the ad-hoc delegate's names, for the problem, change and release cards. */
const whoInclude = { approver: { select: { name: true } }, delegatedTo: { select: { name: true } } } as const;

type Handed = { id: string; module: "change" | "release" | "problem" | "incident" | "service"; reference: string; title: string; href: string | null; to: string; takeBack: Parameters<typeof ConfirmButton>[0]["action"] };

/**
 * Phase 262: the waiting approvals, of any kind, that the person delegated ad hoc. The page shows the
 * ones its lists above leave out (while "original approver may act" is off they are not the person's
 * to decide), only to take back: taking back works whatever the settings, so it must be reachable.
 * They wait on the delegate, so they are not counted as waiting for the person.
 */
async function handedOn(userId: string, prefixes: { incidentPrefix: string; servicePrefix: string; problemPrefix: string; changePrefix: string; releasePrefix: string }, isTechnician: boolean): Promise<Handed[]> {
  const byMe = delegatedByScope(userId);
  const to = { delegatedTo: { select: { name: true } } } as const;
  const [requests, problems, changes, releases] = await Promise.all([
    db.approval.findMany({ where: pendingApprovalWhereIn(byMe), orderBy: { createdAt: "asc" }, include: { ...to, stage: { select: { request: { select: { id: true, number: true, kind: true, subject: true } } } } } }),
    db.problemApproval.findMany({ where: pendingProblemApprovalWhereIn(byMe), orderBy: { createdAt: "asc" }, include: { ...to, level: { select: { problem: { select: { number: true, title: true } } } } } }),
    db.changeApproval.findMany({ where: pendingChangeApprovalWhereIn(byMe), orderBy: { createdAt: "asc" }, include: { ...to, level: { select: { change: { select: { number: true, title: true } } } } } }),
    db.releaseApproval.findMany({ where: pendingReleaseApprovalWhereIn(byMe), orderBy: { createdAt: "asc" }, include: { ...to, level: { select: { release: { select: { number: true, title: true } } } } } }),
  ]);
  const link = (path: string) => (isTechnician ? path : null);
  return [
    ...requests.map((a): Handed => {
      const r = a.stage.request;
      return { id: a.id, module: r.kind === "INCIDENT" ? "incident" : "service", reference: formatRef(r, prefixes), title: r.subject, href: isTechnician ? `/requests/${r.number}?tab=approvals` : `/portal/requests/${r.number}?tab=approvals`, to: a.delegatedTo?.name ?? "-", takeBack: takeBackApprovalAction.bind(null, r.id, a.id) };
    }),
    ...problems.map((a): Handed => {
      const p = a.level.problem;
      return { id: a.id, module: "problem", reference: `${prefixes.problemPrefix}${p.number}`, title: p.title, href: link(`/problems/${p.number}?tab=approvals`), to: a.delegatedTo?.name ?? "-", takeBack: takeBackLevelApprovalAction.bind(null, "problem", a.id) };
    }),
    ...changes.map((a): Handed => {
      const c = a.level.change;
      return { id: a.id, module: "change", reference: `${prefixes.changePrefix}${c.number}`, title: c.title, href: link(`/changes/${c.number}?tab=stages`), to: a.delegatedTo?.name ?? "-", takeBack: takeBackLevelApprovalAction.bind(null, "change", a.id) };
    }),
    ...releases.map((a): Handed => {
      const r = a.level.release;
      return { id: a.id, module: "release", reference: `${prefixes.releasePrefix}${r.number}`, title: r.title, href: link(`/releases/${r.number}?tab=stages`), to: a.delegatedTo?.name ?? "-", takeBack: takeBackLevelApprovalAction.bind(null, "release", a.id) };
    }),
  ];
}

/**
 * Phase 262: the approver hands one problem, change or release approval to someone (while ad-hoc
 * delegation is on), or takes it back (always), as for request approvals.
 */
function LevelDelegation({ kind, approval, userId, adHoc }: { kind: LevelKind; approval: { id: string; approverId: string; delegatedToId: string | null }; userId: string; adHoc: boolean }) {
  if (approval.approverId !== userId) return null;
  if (approval.delegatedToId) {
    return (
      <div className="mt-2">
        <ConfirmButton action={takeBackLevelApprovalAction.bind(null, kind, approval.id)} label="Take back" variant="ghost" />
      </div>
    );
  }
  if (!adHoc) return null;
  const id = `${kind}-delegate-${approval.id}`;
  return (
    <ActionForm action={delegateLevelApprovalAction.bind(null, kind, approval.id)} submitLabel="Delegate" className="mt-2 grid max-w-lg gap-2">
      <Field label="Delegate this approval to (email)" name="delegateEmail" id={id}>
        <Input name="delegateEmail" id={id} type="email" autoComplete="off" />
        <FieldError name="delegateEmail" />
      </Field>
    </ActionForm>
  );
}

/**
 * The card's first line: the module icon, the reference and the title. Technicians get a link
 * to the record; requester approvers do not, since the portal only opens their own requests.
 */
function CardHead({ module, reference, title, href }: { module: "change" | "release" | "problem" | "incident" | "service" | "purchase"; reference: string; title: string; href: string | null }) {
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
