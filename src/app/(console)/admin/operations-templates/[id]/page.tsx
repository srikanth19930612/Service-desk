import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ProjectRulesPanel } from "@/components/project-rules-panel";
import { Card, Checkbox, Field, Input, listToolButton, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { contractTemplateDefaults, purchaseLinesAsText, purchaseTemplateDefaults, purchaseTemplateLines } from "@/lib/operations-templates";
import { readRules } from "@/lib/projects/rules";
import { defaultMemberRoleId } from "@/lib/projects/service";
import { templateMembers } from "@/lib/projects/template-members";
import { dependenciesAsText, milestonesAsText, projectTemplateDefaults, tasksAsText, templateMilestones, templateTasks } from "@/lib/projects/templates";
import { loadPurchaseOptions, purchaseKeep } from "@/lib/purchases/options";
import { deleteOperationsTemplate, saveContractTemplate, savePurchaseTemplate, saveProjectTemplate, templateRuleAction } from "../actions";
import { TemplateMembersPanel } from "./template-members-panel";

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
  const back = { href: "/admin/operations-templates", label: "Project, purchase order and contract templates" };
  const header = (name?: string) => (
    <PageHeader
      back={back}
      title={isNew ? `New ${TITLES[kind]}` : (name ?? "")}
      actions={!isNew ? <ConfirmButton action={deleteOperationsTemplate.bind(null, kind, id)} label="Delete" variant="danger" confirm="Delete this template? Records made from it stay as they are." /> : null}
    />
  );

  if (kind === "project") {
    const row = isNew ? null : await db.projectTemplate.findUnique({ where: { id } });
    if (!isNew && !row) notFound();
    const d = projectTemplateDefaults(row?.defaults);
    const ms = templateMilestones(row?.milestones);
    const ts = templateTasks(row?.tasks);
    const [members, roles, defaultRole] = row
      ? await Promise.all([
          templateMembers(row.id),
          db.projectRole.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
          defaultMemberRoleId(),
        ])
      : [[], [], null];
    const emailOf = new Map(members.map((m) => [m.userId, m.user.email]));
    return (
      <div className="space-y-6">
        <PageHeader
          back={back}
          title={isNew ? `New ${TITLES.project}` : (row?.name ?? "")}
          actions={
            !isNew ? (
              <div className="flex items-center gap-2">
                <Link href={`/admin/operations-templates/project-${id}/dependencies`} className={listToolButton}>
                  Task dependency
                </Link>
                <ConfirmButton action={deleteOperationsTemplate.bind(null, kind, id)} label="Delete" variant="danger" confirm="Delete this template? Records made from it stay as they are." />
              </div>
            ) : null
          }
        />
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
          <Field
            label="Tasks"
            name="tasks"
            hint={`One per line: "Title; milestone; start day; length in days; hours; owner". Everything after the title is optional. The owner is a member of the template, by email${isNew ? " (members are added once the template is saved)" : ""}.`}
          >
            <Textarea name="tasks" rows={6} defaultValue={tasksAsText(ts, (u) => emailOf.get(u))} />
            <FieldError name="tasks" />
          </Field>
          <Field
            label="Task dependencies"
            name="dependencies"
            hint='Which task waits on which, one per line: "Task; the task it waits on", e.g. "Run cutover; Plan cutover". Name a task by its title, or by "#3" (its line in the tasks box) when two tasks share a title. Projects made from the template get the same dependencies.'
          >
            <Textarea name="dependencies" rows={3} defaultValue={dependenciesAsText(ts)} />
            <FieldError name="dependencies" />
          </Field>
          <Footer row={row} />
        </ActionForm>

        {row ? (
          <>
            <section aria-labelledby="template-members" className="space-y-2">
              <div>
                <h2 id="template-members" className="text-[0.9333rem] font-semibold text-sd-title">
                  Members
                </h2>
                <p className="text-sm text-sd-muted">
                  Each project made from this template starts with these people in these project roles; the project manager chosen on the project keeps the manager role. Changes here save at once.
                </p>
              </div>
              <TemplateMembersPanel templateId={row.id} members={members} roleOpts={roles.map((r) => ({ value: r.id, label: r.name }))} defaultRole={defaultRole} />
            </section>
            <section aria-labelledby="template-settings" className="space-y-2">
              <div>
                <h2 id="template-settings" className="text-[0.9333rem] font-semibold text-sd-title">
                  Settings
                </h2>
                <p className="text-sm text-sd-muted">Each project made from this template starts with these rules switched on or off; the project&apos;s own Settings tab can change them after. Changes here save at once.</p>
              </div>
              <Card className="p-4">
                <ProjectRulesPanel rules={readRules(row.settings)} canEdit actionFor={(key, on) => templateRuleAction.bind(null, row.id, key, on)} headingLevel={3} />
              </Card>
            </section>
          </>
        ) : (
          <p className="text-sm text-sd-muted">Members and settings can be added once the template is saved.</p>
        )}
      </div>
    );
  }

  if (kind === "purchase") {
    const [row, products] = await Promise.all([isNew ? null : db.purchaseTemplate.findUnique({ where: { id } }), db.product.findMany({ select: { id: true, name: true } })]);
    if (!isNew && !row) notFound();
    const d = purchaseTemplateDefaults(row?.defaults);
    // The template's own choices stay on offer even if they were switched off since.
    const options = await loadPurchaseOptions(purchaseKeep(d));
    const pick = (k: "vendorId" | "costCenterId" | "glCodeId" | "siteId", label: string, opts: { value: string; label: string }[]) => (
      <Field label={label} name={`d_${k}`}>
        <Select name={`d_${k}`} placeholder="— None —" defaultValue={d[k] ?? ""} options={opts} />
      </Field>
    );
    return (
      <div>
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
          <Field label="Lines" name="lines" hint='Up to 100, one per line: "Description; quantity; unit price; product name". The product is optional.'>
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
    <div>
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
