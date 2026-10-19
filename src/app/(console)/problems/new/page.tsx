import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { Button, ButtonLink, Card, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadProblemOptions } from "@/lib/problems/options";
import { templateDefaults, templateTasks } from "@/lib/problems/templates";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { saveProblem } from "../actions";
import { ProblemForm } from "../problem-form";
import { involvedOptions } from "@/lib/involved";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ModuleFormRules } from "@/components/module-form-rules";

export default async function NewProblemPage({ searchParams }: PageProps<"/problems/new">) {
  const user = await requireUser();
  if (!can(user, "problems", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const fromNumber = Number(sp.fromRequest);
  // Starting from a request copies its subject, description and classification.
  const scope = requestWhereFor(user, "edit");
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.request.findFirst({
          where: { AND: [scope, { number: fromNumber }] },
          select: { id: true, number: true, subject: true, description: true, priorityId: true, impactId: true, urgencyId: true, categoryId: true, subCategoryId: true, itemId: true, siteId: true, groupId: true, problemId: true },
        })
      : null;
  const fromRequestId = source && !source.problemId && oneRequestWhere(user, "edit", source.id) ? source.id : null;
  const [options, templates] = await Promise.all([
    loadProblemOptions(),
    db.problemTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const fromTemplate = template ? templateDefaults(template.defaults) : {};
  const taskCount = template ? templateTasks(template.tasks).length : 0;

  return (
    <FormScreen
      title="New problem"
      subtitle={source ? `Starting from request #${source.number}; it will be linked to this problem.` : "Record the underlying cause behind one or more incidents."}
      right={
        <ButtonLink href="/problems" variant="secondary">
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
              {taskCount ? `${taskCount} task(s) are added when you create the problem.` : ""}
            </p>
          ) : null}
        </Card>
      ) : null}
      <ProblemForm
        additional={<><RecordFieldInputs defs={await recordFieldDefs("PROBLEM")} values={{}} /><ModuleFormRules module="PROBLEM" templateId={template?.id ?? null} isCreate /></>}
        involved={{ options: await involvedOptions(user), assetIds: [], ciIds: [] }}
        key={template?.id ?? "blank"}
        templateId={template?.id}
        action={saveProblem.bind(null, null, fromRequestId)}
        options={options}
        values={source ? { ...source, title: source.subject, status: "OPEN" } : { ...fromTemplate, status: "OPEN" }}
        reportedBy={{ id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "problems", "assign")}
        submitLabel="Create problem"
        cancelHref="/problems"
      />
    </FormScreen>
  );
}
