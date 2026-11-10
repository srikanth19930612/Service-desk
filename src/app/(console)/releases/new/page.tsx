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
import { requestWhereFor } from "@/lib/requests/scope";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { problemWhereFor } from "@/lib/problems/scope";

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
  // Or from a request (its Releases "New"): the subject and description start the release, which is linked to it as one the request started.
  const fromRequestNumber = source ? 0 : (recordNumber(sp.fromRequest) ?? 0);
  const requestScope = fromRequestNumber > 0 ? requestWhereFor(user, "view") : null;
  const fromRequest = requestScope
    ? await db.request.findFirst({ where: { AND: [requestScope, { number: fromRequestNumber, isDeleted: false }] }, select: { id: true, number: true, kind: true, subject: true, description: true } })
    : null;
  const fromRequestRef = fromRequest ? formatRef(fromRequest, await getSetting("requests")) : null;
  // Or from a problem's "Releases caused by problem" (Phase 139): a blank form, the problem linked as one that started it.
  const fromProblemNumber = source || fromRequest ? 0 : (recordNumber(sp.fromProblem) ?? 0);
  const problemScope = fromProblemNumber > 0 ? problemWhereFor(user, "view") : null;
  const fromProblem = problemScope ? await db.problem.findFirst({ where: { AND: [problemScope, { number: fromProblemNumber, isDeleted: false }] }, select: { id: true, number: true } }) : null;
  const problemRef = fromProblem ? `${(await getSetting("itsm")).problemPrefix}${fromProblem.number}` : null;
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
      subtitle={
        source
          ? `Starting from change #${source.number}; it will be linked to this release.`
          : fromRequest
            ? `Starting from request ${fromRequestRef}; it will be linked as a request that started this release.`
            : fromProblem
              ? `Starting from problem ${problemRef}; it will be linked as a problem that started this release.`
              : undefined
      }
      back="/releases"
      template={{
        // Starting from a change copies the change instead, so no templates are offered.
        options: source ? [] : templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        keep: fromRequest ? { fromRequest: String(fromRequest.number) } : fromProblem ? { fromProblem: String(fromProblem.number) } : undefined,
        noneLabel: "— No template —",
        hint: hint || undefined,
      }}
    >
      <ReleaseForm
        customRoles={await customRoleHolders("RELEASE", null)}
        additional={
          <>
            {fromRequest ? <input type="hidden" name="fromRequestId" value={fromRequest.id} /> : null}
            {fromProblem ? <input type="hidden" name="fromProblemId" value={fromProblem.id} /> : null}
            <RecordFieldInputs defs={await recordFieldDefs("RELEASE")} values={{}} />
            <ModuleFormRules module="RELEASE" templateId={template?.id ?? null} isCreate />
          </>
        }
        involved={{ options: await involvedOptions(user), assetIds: [], ciIds: [] }}
        key={template?.id ?? "blank"}
        templateId={template?.id}
        action={saveRelease.bind(null, null, source?.id ?? null)}
        options={options}
        values={
          source
            ? { ...source }
            : { ...(template ? releaseTemplateDefaults(template.defaults) : {}), ...(fromRequest ? { title: fromRequest.subject, description: fromRequest.description } : {}) }
        }
        requester={{ id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "releases", "assign")}
        submitLabel="Create release"
        cancelHref="/releases"
      />
    </FormScreen>
  );
}
