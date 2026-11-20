// A problem's Approvals tab: its levels in order, each with its rule and approvers, the
// decision form for the viewer's own (or delegated) waiting approvals, and "Add approval level".
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { addApprovalLevelAction, decideProblemApprovalAction, deleteApprovalLevelAction } from "@/app/(console)/problems/approval-actions";
import { db } from "@/lib/db";
import { approvalScopeFor } from "@/lib/delegation";
import { isProblemDecidable, problemApprovalLevels, RULE_LABEL } from "@/lib/problems/approvals";
import { formatDateTime } from "@/lib/time";

const DECISION: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Pending", color: "#d97706" },
  APPROVED: { label: "Approved", color: "#16a34a" },
  REJECTED: { label: "Rejected", color: "#dc2626" },
};

export async function ProblemApprovalsTab({ problem, userId, canEdit }: { problem: { id: string; isDeleted: boolean; status: string }; userId: string; canEdit: boolean }) {
  const decidable = isProblemDecidable(problem);
  const [levels, technicians, actFor] = await Promise.all([
    problemApprovalLevels(problem.id),
    canEdit ? db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 500 }) : [],
    // The viewer decides the approvals in their scope (Phase 262): their own, those delegated to them,
    // ad hoc or by date, and those of approvers they cover; the same rule the server enforces.
    approvalScopeFor(db, userId).then((scope) =>
      db.problemApproval.findMany({ where: { AND: [scope, { level: { problemId: problem.id } }] }, select: { id: true } }).then((rows) => rows.map((r) => r.id)),
    ),
  ]);
  const rejected = levels.some((l) => l.status === "REJECTED");
  return (
    <div className="space-y-4">
      <h2 className="text-[0.9333rem] font-semibold text-sd-title">Approvals</h2>
      {levels.length === 0 ? <p className="py-6 text-center text-[0.8667rem] text-sd-muted">No approval configured.</p> : null}
      {levels.map((l) => (
        <Card key={l.id} className="p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[0.8667rem]">
            <span className="font-semibold text-sd-text">
              Level {l.position}: {l.name}
            </span>
            <Badge color={DECISION[l.status].color}>{DECISION[l.status].label}</Badge>
            <span className="text-sd-muted">{RULE_LABEL[l.rule]}</span>
            {l.status === "PENDING" ? (
              <span className="text-[0.8rem] text-amber-700">
                {l.isActive ? (decidable ? `Sent ${l.sentAt ? formatDateTime(l.sentAt) : ""}` : "Not waiting: the problem is not open") : "Waits for the level before"}
              </span>
            ) : l.decidedAt ? (
              <span className="text-[0.8rem] text-sd-muted">Decided {formatDateTime(l.decidedAt)}</span>
            ) : null}
            {canEdit && l.status !== "APPROVED" ? (
              <span className="ml-auto">
                <ConfirmButton action={deleteApprovalLevelAction.bind(null, problem.id, l.id)} label="Delete" variant="ghost" ariaLabel={`Delete level ${l.name}`} confirm={`Delete the level "${l.name}"?`} />
              </span>
            ) : null}
          </div>
          <ul className="space-y-3">
            {l.approvals.map((a) => (
              <li key={a.id} className="text-[0.8667rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{a.approver.name}</span>
                  <Badge color={DECISION[a.status].color}>{DECISION[a.status].label}</Badge>
                  {a.actedAt ? <span className="text-[0.8rem] text-sd-muted">{formatDateTime(a.actedAt)}</span> : null}
                  {a.delegatedTo && a.status === "PENDING" ? <span className="text-[0.8rem] text-sd-muted">Delegated to {a.delegatedTo.name}</span> : null}
                </div>
                {a.comment ? <p className="mt-1 whitespace-pre-wrap text-slate-600">{a.comment}</p> : null}
                {decidable && l.isActive && l.status === "PENDING" && a.status === "PENDING" && actFor.includes(a.id) ? (
                  <ActionForm action={decideProblemApprovalAction.bind(null, a.id)} submitLabel="Submit decision" className="mt-2 max-w-lg space-y-2">
                    <Field label="Decision" name="decision" id={`decision-${a.id}`}>
                      <Select
                        id={`decision-${a.id}`}
                        name="decision"
                        options={[
                          { value: "APPROVED", label: "Approve" },
                          { value: "REJECTED", label: "Reject" },
                        ]}
                        defaultValue="APPROVED"
                      />
                    </Field>
                    <Field label="Comment" name="comment" id={`comment-${a.id}`}>
                      <Textarea id={`comment-${a.id}`} name="comment" rows={2} />
                      <FieldError name="comment" />
                    </Field>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {canEdit && decidable ? (
        rejected ? (
          <p className="text-[0.8667rem] text-sd-muted">The approval was rejected. Delete the rejected level to go on.</p>
        ) : (
          <Card className="p-4">
            <details>
              <summary className="cursor-pointer text-[0.8667rem] font-medium text-indigo-700">Add approval level</summary>
              <p className="mt-2 text-[0.8rem] text-sd-muted">Levels are sent one after another: a level goes out once the one before it is approved.</p>
              <ActionForm action={addApprovalLevelAction.bind(null, problem.id)} submitLabel="Save and send" className="mt-3 space-y-3">
                <Field label="Approval level name" name="name" id="approval-level-name">
                  <Input id="approval-level-name" name="name" maxLength={100} />
                  <FieldError name="name" />
                </Field>
                <Field label="Rule" name="rule" id="approval-level-rule" hint="Anyone: one approval approves, one rejection rejects. Everyone: all must approve. First response: the first decision decides.">
                  <Select id="approval-level-rule" name="rule" options={Object.entries(RULE_LABEL).map(([value, label]) => ({ value, label }))} defaultValue="ANYONE" />
                </Field>
                <Field label="Approvers" name="approvers" id="approval-level-approvers" hint="Hold Ctrl (or Cmd) to pick several.">
                  <select id="approval-level-approvers" name="approvers" multiple className="mt-1 block h-36 w-full rounded border border-sd-input px-2 py-1 text-[0.8667rem]">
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
          </Card>
        )
      ) : canEdit ? (
        <p className="text-[0.8667rem] text-sd-muted">Reopen the problem to send it for approval.</p>
      ) : null}
    </div>
  );
}
