import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { CHAT_PLACEHOLDERS, RESPONSE_KIND_LABEL, RESPONSE_PLACEHOLDERS } from "@/lib/requests/response-templates";
import { deleteResponseTemplate, saveResponseTemplate } from "../actions";

export default async function ResponseTemplateEdit({ params }: PageProps<"/admin/response-templates/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const isNew = id === "new";
  const [row, groups] = await Promise.all([
    isNew ? null : db.responseTemplate.findUnique({ where: { id } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !row) notFound();

  return (
    <div>
      <PageHeader back={{ href: "/admin/response-templates", label: "Reply and resolution templates" }}
        title={isNew ? "New template" : row!.name}
        actions={!isNew ? <ConfirmButton action={deleteResponseTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this template?" /> : null}
      />
      <ActionForm action={saveResponseTemplate.bind(null, isNew ? null : id)}>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem_8rem]">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={row?.name} />
            <FieldError name="name" />
          </Field>
          <Field label="Used for" name="kind">
            <Select
              name="kind"
              defaultValue={row?.kind ?? "REPLY"}
              options={(["REPLY", "RESOLUTION", "CHAT"] as const).map((k) => ({ value: k, label: RESPONSE_KIND_LABEL[k] }))}
            />
          </Field>
          <Field label="Order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} />
            <FieldError name="sortOrder" />
          </Field>
        </div>
        <Field
          label="Text"
          name="body"
          hint={`Placeholders: ${RESPONSE_PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}. In live chat: ${CHAT_PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}`}
        >
          <Textarea name="body" rows={10} defaultValue={row?.body} />
          <FieldError name="body" />
        </Field>
        <Field label="Available to (none chosen means all technicians)" name="groupIds">
          <select id="groupIds" name="groupIds" multiple defaultValue={row?.groupIds ?? []} className="mt-1 block h-28 w-full rounded-md border border-slate-300 px-2 py-1 text-sm">
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <FieldError name="groupIds" />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
