import { ActionForm, FieldError } from "@/components/action-form";
import { ApprovalInfo } from "@/components/approval-info";
import { Badge, Card, Field, Select, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { approvalScopeFor } from "@/lib/delegation";
import { formatDateTime } from "@/lib/time";
import { decide, requestApproval } from "../actions";

const DECISION: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Pending", color: "#d97706" },
  APPROVED: { label: "Approved", color: "#16a34a" },
  REJECTED: { label: "Rejected", color: "#dc2626" },
};

export async function ApprovalsTab({
  requestId,
  userId,
  canEdit,
  decidable,
  timeZone,
}: {
  requestId: string;
  userId: string;
  canEdit: boolean;
  /** False once the request is completed or in the trash: nothing waits, nothing can be sent. */
  decidable: boolean;
  timeZone?: string;
}) {
  const [stages, approvers, actFor] = await Promise.all([
    db.approvalStage.findMany({
      where: { requestId },
      orderBy: { stage: "asc" },
      include: { approvals: { include: { approver: { select: { name: true, email: true } }, delegatedTo: { select: { name: true } } } } },
    }),
    db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 500 }),
    // The viewer decides the approvals in their scope (Phase 261): their own, those delegated to them,
    // ad hoc or by date, and those of approvers they cover; the same rule the server enforces.
    approvalScopeFor(db, userId).then((scope) =>
      db.approval.findMany({ where: { AND: [scope, { stage: { requestId } }] }, select: { id: true } }).then((rows) => rows.map((r) => r.id)),
    ),
  ]);
  const approverOptions = approvers.map((a) => ({ value: a.id, label: `${a.name} (${a.email})` }));

  return (
    <div className="space-y-4">
      {stages.length === 0 ? <p className="text-sm text-slate-500">No approval has been requested.</p> : null}
      {stages.map((s) => (
        <Card key={s.id} className="p-4">
          <div className="mb-2 flex items-center gap-2 text-sm">
            <span className="font-semibold">Stage {s.stage}</span>
            <Badge color={DECISION[s.status].color}>{DECISION[s.status].label}</Badge>
            {s.isActive && s.status === "PENDING" ? (
              <span className="text-xs text-amber-700">{decidable ? "waiting for decisions" : "not waiting: the request is completed"}</span>
            ) : null}
          </div>
          <ul className="space-y-3">
            {s.approvals.map((a) => (
              <li key={a.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{a.approver.name}</span>
                  <Badge color={DECISION[a.status].color}>{DECISION[a.status].label}</Badge>
                  {a.actedAt ? <span className="text-xs text-slate-500">{formatDateTime(a.actedAt, timeZone)}</span> : null}
                  {a.delegatedTo && a.status === "PENDING" ? <span className="text-xs text-slate-500">Delegated to {a.delegatedTo.name}</span> : null}
                </div>
                {a.comment ? <p className="mt-1 whitespace-pre-wrap text-slate-600">{a.comment}</p> : null}
                <ApprovalInfo approval={a} waiting={decidable && a.status === "PENDING" && s.isActive} timeZone={timeZone} />
                {decidable && actFor.includes(a.id) && a.status === "PENDING" && s.isActive ? (
                  <ActionForm action={decide.bind(null, requestId, a.id)} submitLabel="Submit decision" className="mt-2 max-w-lg space-y-2">
                    <Field label="Decision" name="decision">
                      <Select
                        name="decision"
                        options={[
                          { value: "APPROVED", label: "Approve" },
                          { value: "REJECTED", label: "Reject" },
                          { value: "NEED_INFO", label: "Need more info" },
                        ]}
                        defaultValue="APPROVED"
                      />
                    </Field>
                    <Field label="Comment" name="comment" hint="With Need more info, this is the question for the requester.">
                      <Textarea name="comment" rows={2} />
                      <FieldError name="comment" />
                    </Field>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ))}

      {canEdit && !decidable && !stages.some((s) => s.isActive && s.status === "PENDING") ? (
        <p className="text-sm text-slate-500">Reopen the request to send it for approval.</p>
      ) : null}
      {canEdit && decidable && !stages.some((s) => s.isActive && s.status === "PENDING") ? (
        <Card className="p-4">
          <h2 className="mb-1 text-sm font-semibold">{stages.length ? "Request approval again" : "Request approval"}</h2>
          <p className="mb-3 text-xs text-slate-500">
            Each stage starts when the previous one is fully approved. Everyone in a stage must approve; one rejection rejects the request.
          </p>
          <ActionForm action={requestApproval.bind(null, requestId)} submitLabel="Send for approval" className="grid gap-3 sm:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <Field key={n} label={`Stage ${n} approvers${n > 1 ? " (optional)" : ""}`} name={`stage${n}`}>
                <select id={`stage${n}`} name={`stage${n}`} multiple className="mt-1 block h-32 w-full rounded-md border border-slate-300 px-2 py-1 text-sm">
                  {approverOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
            <div className="sm:col-span-3">
              <FieldError name="approvers" />
            </div>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
