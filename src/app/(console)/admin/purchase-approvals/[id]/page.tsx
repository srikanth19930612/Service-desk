import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { KeptEntries } from "@/components/kept-entries";
import { Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { levelFormApprover } from "@/lib/group-members";
import { deleteApprovalLevel, saveApprovalLevel } from "../actions";

export default async function ApprovalLevelEdit({ params }: PageProps<"/admin/purchase-approvals/[id]">) {
  await requireAdmin("admin.assets");
  const { id } = await params;
  const isNew = id === "new";
  const [row, approvers] = await Promise.all([
    isNew ? null : db.purchaseApprovalLevel.findUnique({ where: { id } }),
    // People whose role lets them approve purchases (Phase 283: the save keeps the others named).
    db.user.findMany({ where: levelFormApprover, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  // Phase 283: named approvers the form cannot list, said so (they stay named when it is saved).
  const listed = new Set(approvers.map((u) => u.id));
  const unlisted = row?.approverIds.length ? await db.user.findMany({ where: { id: { in: row.approverIds.filter((x) => !listed.has(x)) } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  if (!isNew && !row) notFound();
  return (
    <div>
      <PageHeader back={{ href: "/admin/purchase-approvals", label: "Purchase approval levels" }}
        title={isNew ? "New approval level" : row!.name}
        actions={!isNew ? <ConfirmButton action={deleteApprovalLevel.bind(null, id)} label="Delete" variant="danger" confirm="Delete this level? Orders already submitted keep their steps." /> : null}
      />
      <ActionForm action={saveApprovalLevel.bind(null, isNew ? null : id)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Level name" name="name" hint='For example "Manager" or "Finance".'>
            <Input name="name" defaultValue={row?.name} maxLength={80} />
            <FieldError name="name" />
          </Field>
          <Field label="Needed for orders of at least" name="minTotal">
            <Input name="minTotal" type="number" min={0} step="0.01" defaultValue={row ? Number(row.minTotal) : 0} />
            <FieldError name="minTotal" />
          </Field>
        </div>
        <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium text-slate-700">Approvers</legend>
          <p className="mb-2 text-xs text-slate-500">Leave all unticked to let anyone who may approve purchases decide this level. Nobody can approve their own order.</p>
          {approvers.length === 0 ? <p className="text-sm text-slate-500">No one has a role that may approve purchases yet.</p> : null}
          {/* Phase 310: each with a Remove box (Phase 283 only named them). */}
          <KeptEntries
            entries={unlisted}
            intro="Also named, but switched off or no longer able to approve purchases (kept when you save)."
            note="With nobody named left, anyone who may approve purchases decides this level."
          />
          <div className="grid gap-1 sm:grid-cols-2">
            {approvers.map((u) => (
              <label key={u.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="approverIds" value={u.id} defaultChecked={row?.approverIds.includes(u.id)} />
                {u.name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex items-end gap-6">
          <Field label="Order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
        </div>
      </ActionForm>
    </div>
  );
}
