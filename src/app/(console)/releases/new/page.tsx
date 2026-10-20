import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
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
import { customRoleHolders } from "@/lib/stage-roles";
import { recordNumber } from "@/lib/record-number";

export default async function NewReleasePage({ searchParams }: PageProps<"/releases/new">) {
  const user = await requireUser();
  if (!can(user, "releases", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const fromNumber = recordNumber(sp.fromChange) ?? 0;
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
  // Under the header: what the chosen template adds.
  const hint = template && !source ? [template.description, taskCount ? `${taskCount} task(s) are added when you create the release.` : null].filter(Boolean).join(" ") : "";

  return (
    <FormScreen
      title="New release"
      subtitle={source ? `Starting from change #${source.number}; it will be linked to this release.` : undefined}
      back="/releases"
      template={{
        // Starting from a change copies the change instead, so no templates are offered.
        options: source ? [] : templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        noneLabel: "— No template —",
        hint: hint || undefined,
      }}
    >
      <ReleaseForm
        customRoles={await customRoleHolders("RELEASE", null)}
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
