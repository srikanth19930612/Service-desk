import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { contractTemplateDefaults, purchaseLinesAsText, purchaseTemplateDefaults, purchaseTemplateLines } from "@/lib/operations-templates";
import { milestonesAsText, projectTemplateDefaults, tasksAsText, templateMilestones, templateTasks } from "@/lib/projects/templates";
import { loadPurchaseOptions } from "@/lib/purchases/options";
import { deleteOperationsTemplate, saveContractTemplate, savePurchaseTemplate, saveProjectTemplate } from "../actions";

type Kind = "project" | "purchase" | "contract";
const TITLES: Record<Kind, string> = { project: "project template", purchase: "purchase order template", contract: "contract template" };

function Common({ row }: { row: { name: string; description: string | null; isActive: boolean; sortOrder: number } | null }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Template name" name="name">
        <Input name="name" defaultValue={row?.name} maxLength={120} />
        <FieldError name="name" />
      </Field>
      <Field label="About this template" name="description" hint="Shown when someone picks the template.">
        <Input name="description" defaultValue={row?.description ?? ""} maxLength={500} />
      </Field>
    </div>
  );
}

function Footer({ row }: { row: { isActive: boolean; sortOrder: number } | null }) {
  return (
    <div className="flex items-end gap-6">
      <Field label="Order" name="sortOrder">
        <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} className="w-28" />
      </Field>
      <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
    </div>
  );
}

/** One page for the three kinds: ids are "<kind>-<id>" or "<kind>-new". */
export default async function OperationsTemplateEdit({ params }: PageProps<"/admin/operations-templates/[id]">) {
  await requireAdmin("admin.assets");
  const m = /^(project|purchase|contract)-(.+)$/.exec((await params).id);
  if (!m) notFound();
  const kind = m[1] as Kind;
  const id = m[2];
  const isNew = id === "new";
  const back = (
    <Link href="/admin/operations-templates" className="text-sm text-indigo-700 hover:underline">
      ← Project, purchase order and contract templates
    </Link>
  );
  const header = (name?: string) => (
    <PageHeader
      title={isNew ? `New ${TITLES[kind]}` : (name ?? "")}
      actions={!isNew ? <ConfirmButton action={deleteOperationsTemplate.bind(null, kind, id)} label="Delete" variant="danger" confirm="Delete this template? Records made from it stay as they are." /> : null}
    />
  );

  if (kind === "project") {
    const row = isNew ? null : await db.projectTemplate.findUnique({ where: { id } });
    if (!isNew && !row) notFound();
    const d = projectTemplateDefaults(row?.defaults);
    const ms = templateMilestones(row?.milestones);
    return (
      <div className="max-w-3xl">
        {back}
        {header(row?.name)}
        <ActionForm action={saveProjectTemplate.bind(null, isNew ? null : id)} className="space-y-4">
          <Common row={row} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project title" name="d_title">
              <Input name="d_title" defaultValue={d.title ?? ""} maxLength={200} />
            </Field>
            <Field label="Estimated hours" name="d_estimatedHours">
              <Input name="d_estimatedHours" type="number" min={0} defaultValue={d.estimatedHours ?? ""} />
              <FieldError name="d_estimatedHours" />
            </Field>
          </div>
          <Field label="Project description" name="d_description">
            <Textarea name="d_description" rows={3} defaultValue={d.description ?? ""} />
          </Field>
          <Field label="Milestones" name="milestones" hint='One per line: "Title; days after the project start", e.g. "Design sign-off; 10".'>
            <Textarea name="milestones" rows={4} defaultValue={milestonesAsText(ms)} />
            <FieldError name="milestones" />
          </Field>
          <Field label="Tasks" name="tasks" hint='One per line: "Title; milestone; start day; length in days; hours". Everything after the title is optional.'>
            <Textarea name="tasks" rows={6} defaultValue={tasksAsText(templateTasks(row?.tasks))} />
            <FieldError name="tasks" />
          </Field>
          <Footer row={row} />
        </ActionForm>
      </div>
    );
  }

  if (kind === "purchase") {
    const [row, options, products] = await Promise.all([
      isNew ? null : db.purchaseTemplate.findUnique({ where: { id } }),
      loadPurchaseOptions(),
      db.product.findMany({ select: { id: true, name: true } }),
    ]);
    if (!isNew && !row) notFound();
    const d = purchaseTemplateDefaults(row?.defaults);
    const pick = (k: "vendorId" | "costCenterId" | "glCodeId" | "siteId", label: string, opts: { value: string; label: string }[]) => (
      <Field label={label} name={`d_${k}`}>
        <Select name={`d_${k}`} placeholder="— None —" defaultValue={d[k] ?? ""} options={opts} />
      </Field>
    );
    return (
      <div className="max-w-3xl">
        {back}
        {header(row?.name)}
        <ActionForm action={savePurchaseTemplate.bind(null, isNew ? null : id)} className="space-y-4">
          <Common row={row} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Order title" name="d_title">
              <Input name="d_title" defaultValue={d.title ?? ""} maxLength={200} />
            </Field>
            {pick("vendorId", "Vendor", options.vendor)}
            {pick("siteId", "Deliver to site", options.site)}
            {pick("costCenterId", "Cost centre", options.costCenter)}
            {pick("glCodeId", "GL code", options.glCode)}
          </div>
          <Field label="Notes" name="d_notes">
            <Textarea name="d_notes" rows={2} defaultValue={d.notes ?? ""} />
          </Field>
          <Field label="Lines" name="lines" hint='Up to 8, one per line: "Description; quantity; unit price; product name". The product is optional.'>
            <Textarea name="lines" rows={6} defaultValue={purchaseLinesAsText(purchaseTemplateLines(row?.lines), products)} />
            <FieldError name="lines" />
          </Field>
          <Footer row={row} />
        </ActionForm>
      </div>
    );
  }

  const [row, types, vendors] = await Promise.all([
    isNew ? null : db.contractTemplate.findUnique({ where: { id } }),
    db.contractType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !row) notFound();
  const d = contractTemplateDefaults(row?.defaults);
  return (
    <div className="max-w-3xl">
      {back}
      {header(row?.name)}
      <ActionForm action={saveContractTemplate.bind(null, isNew ? null : id)} className="space-y-4">
        <Common row={row} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contract name" name="d_name">
            <Input name="d_name" defaultValue={d.name ?? ""} maxLength={200} />
          </Field>
          <Field label="Type" name="d_contractTypeId">
            <Select name="d_contractTypeId" placeholder="— None —" defaultValue={d.contractTypeId ?? ""} options={types.map((t) => ({ value: t.id, label: t.name }))} />
          </Field>
          <Field label="Vendor" name="d_vendorId">
            <Select name="d_vendorId" placeholder="— None —" defaultValue={d.vendorId ?? ""} options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
          </Field>
          <Field label="Value" name="d_value">
            <Input name="d_value" type="number" min={0} step="0.01" defaultValue={d.value ?? ""} />
            <FieldError name="d_value" />
          </Field>
          <Field label="Length (months)" name="durationMonths" hint="The end date offered is this long after the start.">
            <Input name="durationMonths" type="number" min={1} max={120} defaultValue={row?.durationMonths ?? ""} />
            <FieldError name="durationMonths" />
          </Field>
          <Field label="Remind days before the end" name="d_notifyDaysBefore">
            <Input name="d_notifyDaysBefore" type="number" min={0} max={365} defaultValue={d.notifyDaysBefore ?? ""} />
            <FieldError name="d_notifyDaysBefore" />
          </Field>
        </div>
        <Field label="Contract description" name="d_description">
          <Textarea name="d_description" rows={3} defaultValue={d.description ?? ""} />
        </Field>
        <Footer row={row} />
      </ActionForm>
    </div>
  );
}
