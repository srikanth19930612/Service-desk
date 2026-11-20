// A change or release stage's Approvals: its levels in order, each with its rule and approvers,
// the decision form for the viewer's own (or delegated) waiting approvals, and "Add approval
// level" for the people who may add them. The record's own server actions are passed in.
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Field, Input, Select, Textarea } from "@/components/ui";
import { RULE_LABEL, type Decision, type LevelRule } from "@/lib/approval-rule";
import { formatDateTime } from "@/lib/time";

const DECISION: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Pending", color: "#d97706" },
  APPROVED: { label: "Approved", color: "#16a34a" },
  REJECTED: { label: "Rejected", color: "#dc2626" },
};

type FormAction = Parameters<typeof ActionForm>[0]["action"];
type ButtonAction = Parameters<typeof ConfirmButton>[0]["action"];
type Level = {
  id: string;
  position: number;
  name: string;
  rule: LevelRule;
  status: Decision;
  isActive: boolean;
  sentAt: Date | null;
  decidedAt: Date | null;
  approvals: { id: string; status: Decision; comment: string | null; actedAt: Date | null; approver: { id: string; name: string }; delegatedTo: { name: string } | null }[];
};

export function StageApprovals({
  actions,
  stage,
  label,
  levels,
  isCurrent,
  canAdd,
  canDelete,
  actFor,
  technicians,
  delegation,
}: {
  /** The record's server actions: add a level to this stage, delete a level, decide an approval. */
  actions: { add: FormAction; remove: (levelId: string) => ButtonAction; decide: (approvalId: string) => FormAction; noun: string };
  stage: string;
  label: string;
  levels: Level[];
  /** The record is in this stage (and open): its levels wait and can be decided. */
  isCurrent: boolean;
  canAdd: boolean;
  /** Setup > Release roles: Allow to delete approvals. */
  canDelete: boolean;
  /** The approvals the viewer decides (Phase 262: those in their scope, approvalScopeFor). */
  actFor: string[];
  technicians: { id: string; name: string; email: string }[];
  /**
   * Phase 263: ad-hoc delegation from the stage. The approver, or the record's manager, hands a
   * waiting approval to someone (while ad-hoc delegation is on) or takes it back (always).
   */
  delegation?: { delegate: (approvalId: string) => FormAction; takeBack: (approvalId: string) => ButtonAction; viewerId: string; isManager: boolean; adHoc: boolean };
}) {
  const rejected = levels.some((l) => l.status === "REJECTED");
  return (
    <section aria-label={`${label} approvals`} className="mt-3 space-y-2 border-t border-sd-border pt-3">
      <h4 className="text-[0.8667rem] font-medium text-sd-title">Approvals</h4>
      {levels.length === 0 ? <p className="text-[0.8667rem] text-sd-muted">No approval configured.</p> : null}
      {levels.map((l) => (
        <div key={l.id} className="rounded border border-sd-border p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[0.8667rem]">
            <span className="font-semibold text-sd-text">
              Level {l.position}: {l.name}
            </span>
            <Badge color={DECISION[l.status].color}>{DECISION[l.status].label}</Badge>
            <span className="text-sd-muted">{RULE_LABEL[l.rule]}</span>
            {l.status === "PENDING" ? (
              <span className="text-[0.8rem] text-amber-700">{l.isActive ? `Sent ${l.sentAt ? formatDateTime(l.sentAt) : ""}` : isCurrent ? "Waits for the level before" : `Sent when the ${actions.noun} is in this stage`}</span>
            ) : l.decidedAt ? (
              <span className="text-[0.8rem] text-sd-muted">Decided {formatDateTime(l.decidedAt)}</span>
            ) : null}
            {canDelete && l.status !== "APPROVED" ? (
              <span className="ml-auto">
                <ConfirmButton action={actions.remove(l.id)} label="Delete" variant="ghost" ariaLabel={`Delete level ${l.name}`} confirm={`Delete the level "${l.name}"?`} />
              </span>
            ) : null}
          </div>
          <ul className="space-y-2">
            {l.approvals.map((a) => (
              <li key={a.id} className="text-[0.8667rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{a.approver.name}</span>
                  <Badge color={DECISION[a.status].color}>{DECISION[a.status].label}</Badge>
                  {a.actedAt ? <span className="text-[0.8rem] text-sd-muted">{formatDateTime(a.actedAt)}</span> : null}
                  {a.delegatedTo && a.status === "PENDING" ? <span className="text-[0.8rem] text-sd-muted">Delegated to {a.delegatedTo.name}</span> : null}
                </div>
                {a.comment ? <p className="mt-1 whitespace-pre-wrap text-slate-600">{a.comment}</p> : null}
                {isCurrent && l.isActive && l.status === "PENDING" && a.status === "PENDING" && actFor.includes(a.id) ? (
                  <ActionForm action={actions.decide(a.id)} submitLabel="Submit decision" className="mt-2 max-w-lg space-y-2">
                    <Field label="Decision" name="decision" id={`rdecision-${a.id}`}>
                      <Select
                        id={`rdecision-${a.id}`}
                        name="decision"
                        options={[
                          { value: "APPROVED", label: "Approve" },
                          { value: "REJECTED", label: "Reject" },
                        ]}
                        defaultValue="APPROVED"
                      />
                    </Field>
                    <Field label="Comment" name="comment" id={`rcomment-${a.id}`}>
                      <Textarea id={`rcomment-${a.id}`} name="comment" rows={2} />
                      <FieldError name="comment" />
                    </Field>
                  </ActionForm>
                ) : null}
                {delegation && isCurrent && l.isActive && l.status === "PENDING" && a.status === "PENDING" && (a.approver.id === delegation.viewerId || delegation.isManager) ? (
                  a.delegatedTo ? (
                    <div className="mt-2">
                      <ConfirmButton action={delegation.takeBack(a.id)} label="Take back" variant="ghost" ariaLabel={`Take back ${a.approver.name}'s approval`} />
                    </div>
                  ) : delegation.adHoc ? (
                    <ActionForm action={delegation.delegate(a.id)} submitLabel="Delegate" className="mt-2 grid max-w-lg gap-2">
                      <Field label="Delegate this approval to (email)" name="delegateEmail" id={`stage-delegate-${a.id}`}>
                        <Input id={`stage-delegate-${a.id}`} name="delegateEmail" type="email" autoComplete="off" />
                        <FieldError name="delegateEmail" />
                      </Field>
                    </ActionForm>
                  ) : null
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {canAdd ? (
        rejected ? (
          <p className="text-[0.8667rem] text-sd-muted">This stage&apos;s approval was rejected. Delete the rejected level to go on.</p>
        ) : (
          <details data-item={`add-approval-${stage}`}>
            <summary className="cursor-pointer text-[0.8667rem] font-medium text-indigo-700">Add approval level</summary>
            <p className="mt-2 text-[0.8rem] text-sd-muted">Levels go out one after another while the {actions.noun} is in this stage; it cannot move on until they are approved.</p>
            <ActionForm action={actions.add} submitLabel="Save and send" className="mt-3 max-w-xl space-y-3">
              <Field label="Approval level name" name="name" id={`rlevel-name-${stage}`}>
                <Input id={`rlevel-name-${stage}`} name="name" maxLength={100} />
                <FieldError name="name" />
              </Field>
              <Field label="Rule" name="rule" id={`rlevel-rule-${stage}`} hint="Anyone: one approval approves, one rejection rejects. Everyone: all must approve. First response: the first decision decides.">
                <Select id={`rlevel-rule-${stage}`} name="rule" options={Object.entries(RULE_LABEL).map(([value, text]) => ({ value, label: text }))} defaultValue="ANYONE" />
              </Field>
              <Field label="Approvers" name="approvers" id={`rlevel-approvers-${stage}`} hint="Hold Ctrl (or Cmd) to pick several.">
                <select id={`rlevel-approvers-${stage}`} name="approvers" multiple className="mt-1 block h-32 w-full rounded border border-sd-input px-2 py-1 text-[0.8667rem]">
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.email})
                    </option>
                  ))}
                </select>
                <FieldError name="approvers" />
              </Field>
            </ActionForm>
          </details>
        )
      ) : null}
    </section>
  );
}
