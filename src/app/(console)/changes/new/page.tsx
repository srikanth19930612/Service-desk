import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { cx } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { parseTemplateDefaults, parseTemplateTasks, templateWorkflowAllowed } from "@/lib/changes/templates";
import { db } from "@/lib/db";
import { requestWhereFor } from "@/lib/requests/scope";
import { saveChange } from "../actions";
import { ChangeForm } from "../change-form";
import { involvedOptions } from "@/lib/involved";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ModuleFormRules } from "@/components/module-form-rules";
import { customRoleHolders } from "@/lib/stage-roles";
import { recordNumber } from "@/lib/record-number";

export default async function NewChangePage({ searchParams }: PageProps<"/changes/new">) {
  const user = await requireUser();
  if (!can(user, "changes", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const fromNumber = recordNumber(sp.fromRequest) ?? 0;
  const scope = requestWhereFor(user, "view");
  // Starting from a request copies its subject and classification and links it.
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.request.findFirst({
          where: { AND: [scope, { number: fromNumber }] },
          select: {
            id: true,
            number: true,
            subject: true,
            description: true,
            priorityId: true,
            impactId: true,
            urgencyId: true,
            categoryId: true,
            subCategoryId: true,
            itemId: true,
            siteId: true,
            requester: { select: { id: true, name: true, email: true } },
          },
        })
      : null;
  const [options, templates] = await Promise.all([
    loadChangeOptions(),
    db.changeTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { workflow: true } }),
  ]);
  const template = templates.find((t) => t.id === sp.template) ?? null;
  const standard = template ? template.preApproved && templateWorkflowAllowed(template) : false;
  const defaults = template ? parseTemplateDefaults(template.defaults) : {};
  const taskCount = template ? parseTemplateTasks(template.tasks).length : 0;
  const base = source ? { ...source, title: source.subject } : {};
  // A request's own details win over template defaults.
  const values = { ...(template?.changeTypeId ? { changeTypeId: template.changeTypeId } : {}), ...defaults, ...Object.fromEntries(Object.entries(base).filter(([, v]) => v !== null && v !== "")) };
  // Under the header: where the change starts from, and what the chosen template does.
  const hint =
    source || template ? (
      <>
        {source ? <span className="block">Starting from request #{source.number}; it will be linked as the request that started this change.</span> : null}
        {template ? (
          <span role="status" className={cx("block", standard && "text-green-700")}>
            {standard ? `Standard change: "${template.name}" is pre-approved, so this change skips CAB evaluation.` : `Using the template "${template.name}".`}
            {taskCount ? ` ${taskCount} task${taskCount === 1 ? "" : "s"} will be added.` : ""}
            {template.description ? ` ${template.description}` : ""}
          </span>
        ) : null}
      </>
    ) : undefined;

  return (
    <FormScreen
      title="New change"
      back="/changes"
      template={{
        options: templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        keep: source ? { fromRequest: String(source.number) } : undefined,
        hint,
        noneLabel: "— No template —",
      }}
    >
      <ChangeForm
        customRoles={await customRoleHolders("CHANGE", null)}
        additional={<><RecordFieldInputs defs={await recordFieldDefs("CHANGE")} values={{}} /><ModuleFormRules module="CHANGE" templateId={template?.id ?? null} isCreate /></>}
        involved={{ options: await involvedOptions(user), assetIds: [], ciIds: [] }}
        key={template?.id ?? "none"}
        action={saveChange.bind(null, null, source?.id ?? null, template?.id ?? null)}
        options={options}
        values={values}
        requester={source?.requester ?? { id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "changes", "assign")}
        canChangeWorkflow={can(user, "changes", "approve")}
        submitLabel="Create change"
        cancelHref="/changes"
      />
    </FormScreen>
  );
}
