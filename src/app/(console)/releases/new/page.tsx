import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { Button, ButtonLink, Card, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { loadReleaseOptions } from "@/lib/releases/options";
import { releaseTemplateDefaults, releaseTemplateTasks } from "@/lib/releases/templates";
import { saveRelease } from "../actions";
import { ReleaseForm } from "../release-form";
import { involvedOptions } from "@/lib/involved";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ModuleFormRules } from "@/components/module-form-rules";

export default async function NewReleasePage({ searchParams }: PageProps<"/releases/new">) {
  const user = await requireUser();
  if (!can(user, "releases", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const fromNumber = Number(sp.fromChange);
  const scope = changeWhereFor(user, "view");
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.change.findFirst({ where: { AND: [scope, { number: fromNumber }] }, select: { id: true, number: true, title: true, description: true, priorityId: true, riskId: true, siteId: true, groupId: true } })
      : null;
  const [options, templates] = await Promise.all([
    loadReleaseOptions(),
    db.releaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const taskCount = template ? releaseTemplateTasks(template.tasks).length : 0;
  return (
    <FormScreen
      title="New release"
      subtitle={source ? `Starting from change #${source.number}; it will be linked to this release.` : undefined}
      right={
        <ButtonLink href="/releases" variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      {templates.length && !source ? (
        <Card className="mb-5 max-w-3xl p-4">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-700">Start from a template</span>
              <Select name="template" placeholder="— No template —" defaultValue={template?.id ?? ""} options={templates.map((t) => ({ value: t.id, label: t.name }))} />
            </label>
            <Button type="submit" variant="secondary">
              Use template
            </Button>
          </form>
          {template ? (
            <p className="mt-2 text-sm text-slate-500">
              {template.description ? `${template.description} ` : ""}
              {taskCount ? `${taskCount} task(s) are added when you create the release.` : ""}
            </p>
          ) : null}
        </Card>
      ) : null}
      <ReleaseForm
        additional={<><RecordFieldInputs defs={await recordFieldDefs("RELEASE")} values={{}} /><ModuleFormRules module="RELEASE" templateId={template?.id ?? null} isCreate /></>}
        involved={{ options: await involvedOptions(user), assetIds: [], ciIds: [] }}
        key={template?.id ?? "blank"}
        templateId={template?.id}
        action={saveRelease.bind(null, null, source?.id ?? null)}
        options={options}
        values={source ? { ...source } : template ? releaseTemplateDefaults(template.defaults) : {}}
        requester={{ id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "releases", "assign")}
        submitLabel="Create release"
        cancelHref="/releases"
      />
    </FormScreen>
  );
}
