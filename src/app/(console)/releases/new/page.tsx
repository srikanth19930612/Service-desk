import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { changeRef } from "@/lib/changes/service";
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
import { linkedCiIds } from "@/components/ci-links";
import { linkedAssetIds } from "@/lib/assets/links";
import { readCopyParts } from "@/lib/releases/copy-parts";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_ROLES } from "@/lib/releases/stages";

/** Phase 199: the release's own fields a copy always starts with (the reference's Release Fields; not its dates). */
const COPIED_FIELDS = [
  "title",
  "description",
  "typeId",
  "impactId",
  "urgencyId",
  "priorityId",
  "riskId",
  "reasonId",
  "siteId",
  "groupId",
  "servicesAffected",
  "categoryId",
  "subCategoryId",
  "itemId",
] as const;

export default async function NewReleasePage({ searchParams }: PageProps<"/releases/new">) {
  const user = await requireUser();
  if (!can(user, "releases", "create")) redirect("/forbidden");
  const sp = await searchParams;
  // Phase 199: Copy release's second step: the form filled in from a release the person may see.
  const copyNumber = recordNumber(sp.copy) ?? 0;
  const copyScope = copyNumber > 0 ? releaseWhereFor(user, "view") : null;
  const copy = copyScope
    ? await db.release.findFirst({ where: { AND: [copyScope, { number: copyNumber, isDeleted: false }] }, include: { requester: { select: { id: true, name: true, email: true } } } })
    : null;
  const copyParts = copy ? readCopyParts(sp.p) : new Set<string>();
  // Its people come along when Release roles is ticked, for someone who may assign them.
  const copyRoles = Boolean(copy) && copyParts.has("roles") && can(user, "releases", "assign");
  const fromNumber = copy ? 0 : (recordNumber(sp.fromChange) ?? 0);
  const scope = changeWhereFor(user, "view");
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.change.findFirst({ where: { AND: [scope, { number: fromNumber }] }, select: { id: true, number: true, title: true, description: true, priorityId: true, riskId: true, siteId: true, groupId: true } })
      : null;
  // Or from a request (its Releases "New"): the subject and description start the release, which is linked to it as one the request started.
  const fromRequestNumber = source || copy ? 0 : (recordNumber(sp.fromRequest) ?? 0);
  const requestScope = fromRequestNumber > 0 ? requestWhereFor(user, "view") : null;
  const fromRequest = requestScope
    ? await db.request.findFirst({ where: { AND: [requestScope, { number: fromRequestNumber, isDeleted: false }] }, select: { id: true, number: true, kind: true, subject: true, description: true } })
    : null;
  const fromRequestRef = fromRequest ? formatRef(fromRequest, await getSetting("requests")) : null;
  // Or from a problem's "Releases caused by problem" (Phase 139): a blank form, the problem linked as one that started it.
  const fromProblemNumber = source || fromRequest || copy ? 0 : (recordNumber(sp.fromProblem) ?? 0);
  const problemScope = fromProblemNumber > 0 ? problemWhereFor(user, "view") : null;
  const fromProblem = problemScope ? await db.problem.findFirst({ where: { AND: [problemScope, { number: fromProblemNumber, isDeleted: false }] }, select: { id: true, number: true } }) : null;
  const problemRef = fromProblem ? `${(await getSetting("itsm")).problemPrefix}${fromProblem.number}` : null;
  const [options, templates] = await Promise.all([
    loadReleaseOptions(),
    db.releaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  // A copy keeps the source's template (set once it is created), so none is picked here.
  const template = !copy && typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const taskCount = template ? releaseTemplateTasks(template.tasks).length : 0;
  // Under the header: what the chosen template adds.
  const hint = template && !source ? [template.description, taskCount ? `${taskCount} task(s) are added when you create the release.` : null].filter(Boolean).join(" ") : "";
  const copyRef = copy ? `${(await getSetting("itsm")).releasePrefix}${copy.number}` : null;
  const copyCis = copy ? await linkedCiIds("release", copy.id) : [];
  const copyAssets = copy ? await linkedAssetIds("release", copy.id) : [];
  const copyValues = copy
    ? {
        ...Object.fromEntries(COPIED_FIELDS.map((k) => [k, copy[k]])),
        ...(copyRoles ? Object.fromEntries(RELEASE_ROLES.filter((r) => r.key !== "requester").map((r) => [r.field, copy[r.field]])) : {}),
      }
    : null;

  return (
    <FormScreen
      title="New release"
      subtitle={
        copy
          ? `Copying release ${copyRef}; the parts you chose are copied to it when you create it.`
          : source
          ? `Starting from change ${await changeRef(source.number)}; it will be linked to this release.`
          : fromRequest
            ? `Starting from request ${fromRequestRef}; it will be linked as a request that started this release.`
            : fromProblem
              ? `Starting from problem ${problemRef}; it will be linked as a problem that started this release.`
              : undefined
      }
      back="/releases"
      template={{
        // Starting from a change copies the change instead, and a copy keeps its source's: no templates are offered.
        options: source || copy ? [] : templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        keep: fromRequest ? { fromRequest: String(fromRequest.number) } : fromProblem ? { fromProblem: String(fromProblem.number) } : undefined,
        noneLabel: "— No template —",
        hint: hint || undefined,
      }}
    >
      <ReleaseForm
        customRoles={await customRoleHolders("RELEASE", copyRoles && copy ? copy.id : null)}
        additional={
          <>
            {fromRequest ? <input type="hidden" name="fromRequestId" value={fromRequest.id} /> : null}
            {fromProblem ? <input type="hidden" name="fromProblemId" value={fromProblem.id} /> : null}
            {copy ? <input type="hidden" name="copyFrom" value={copy.id} /> : null}
            {copy ? <input type="hidden" name="copyParts" value={[...copyParts].join(",")} /> : null}
            <RecordFieldInputs defs={await recordFieldDefs("RELEASE")} values={copy ? copy.customFields : {}} />
            <ModuleFormRules module="RELEASE" templateId={template?.id ?? null} isCreate />
          </>
        }
        involved={{ options: await involvedOptions(user, copyCis, copyAssets), assetIds: copyAssets, ciIds: copyCis }}
        key={copy ? `copy-${copy.id}` : (template?.id ?? "blank")}
        templateId={template?.id}
        action={saveRelease.bind(null, null, source?.id ?? null)}
        options={options}
        values={
          copyValues
            ? copyValues
            : source
              ? { ...source }
              : { ...(template ? releaseTemplateDefaults(template.defaults) : {}), ...(fromRequest ? { title: fromRequest.subject, description: fromRequest.description } : {}) }
        }
        requester={copy ? copy.requester : { id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "releases", "assign")}
        submitLabel="Create release"
        cancelHref="/releases"
      />
    </FormScreen>
  );
}
