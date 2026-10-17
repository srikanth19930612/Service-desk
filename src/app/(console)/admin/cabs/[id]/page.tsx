import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveCab } from "../../change-admin/actions";

export default async function CabEdit({ params }: PageProps<"/admin/cabs/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const cab = isNew ? null : await db.cab.findUnique({ where: { id }, include: { members: { include: { user: { select: { id: true, name: true, email: true } } } } } });
  if (!isNew && !cab) notFound();

  return (
    <div>
      <Link href="/admin/cabs" className="text-sm text-indigo-700 hover:underline">
        ← Change advisory boards
      </Link>
      <PageHeader title={isNew ? "New CAB" : `Edit ${cab!.name}`} />
      <ActionForm action={saveCab.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={cab?.name} />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Input name="description" defaultValue={cab?.description ?? ""} />
        </Field>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Members</legend>
          <div className="mt-1 space-y-1">
            {cab?.members.length ? (
              cab.members.map((m) => (
                <Checkbox key={m.userId} name="memberIds" value={m.userId} label={`${m.user.name} (${m.user.email})`} defaultChecked />
              ))
            ) : (
              <p className="text-xs text-slate-500">No members yet.</p>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">Untick someone to remove them.</p>
        </fieldset>
        <div>
          <span className="block text-sm font-medium text-slate-700">Add a member</span>
          <UserPicker name="memberIds" label="Add a member" />
        </div>
        <Checkbox name="isActive" label="Active" defaultChecked={cab ? cab.isActive : true} />
      </ActionForm>
    </div>
  );
}
