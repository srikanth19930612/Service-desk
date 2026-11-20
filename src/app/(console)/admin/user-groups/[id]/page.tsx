import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { userGroupFormMember } from "@/lib/group-members";
import { deleteUserGroup, saveUserGroup } from "../actions";

export default async function UserGroupEdit({ params }: PageProps<"/admin/user-groups/[id]">) {
  await requireAdmin("admin.users");
  const { id } = await params;
  const isNew = id === "new";
  const [group, users] = await Promise.all([
    isNew ? null : db.userGroup.findUnique({ where: { id }, include: { members: true } }),
    // The people to pick (Phase 283: the save keeps the other members, see group-members.ts).
    db.user.findMany({ where: userGroupFormMember, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);
  if (!isNew && !group) notFound();
  const members = group?.members.map((m) => m.userId) ?? [];

  return (
    <div>
      <PageHeader back={{ href: "/admin/user-groups", label: "User groups" }}
        title={isNew ? "New user group" : group!.name}
        actions={
          !isNew ? <ConfirmButton action={deleteUserGroup.bind(null, id)} label="Delete" variant="danger" confirm="Delete this group?" /> : null
        }
      />
      <ActionForm action={saveUserGroup.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={group?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={group?.description ?? undefined} />
        </Field>
        <Field label="Members" name="memberIds" hint="Hold Ctrl (or Cmd) to select several.">
          <select
            id="memberIds"
            name="memberIds"
            multiple
            defaultValue={members}
            className="mt-1 block h-64 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.email})
              </option>
            ))}
          </select>
        </Field>
      </ActionForm>
    </div>
  );
}
