import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { CHANGE_STAGE_FIELDS, PROBLEM_CLOSE_FIELDS, RELEASE_STAGE_FIELDS, REQUEST_CLOSE_FIELDS } from "@/lib/closure-rules";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { TASK_CLOSE_FIELDS } from "@/lib/tasks/fields";
import { saveClosureRules, type ClosureModule } from "./actions";

const TABS: [ClosureModule, string][] = [
  ["request", "Request"],
  ["problem", "Problem"],
  ["change", "Change"],
  ["release", "Release"],
  ["purchase", "Purchase order"],
  ["task", "Task"],
];

function Boxes({ name, fields, checked }: { name: string; fields: { key: string; label: string }[]; checked: string[] }) {
  return (
    <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map((f) => (
        <label key={f.key} className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
          <input type="checkbox" name={name} value={f.key} defaultChecked={checked.includes(f.key)} />
          {f.label}
        </label>
      ))}
    </div>
  );
}

function Tick({ name, label, checked }: { name: string; label: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
      <input type="checkbox" name={name} defaultChecked={checked} />
      {label}
    </label>
  );
}

const section = "mb-2 text-sm font-semibold text-sd-title";

export default async function ClosureRulesPage({ searchParams }: PageProps<"/admin/closure-rules">) {
  await requireAdmin("admin.helpdesk");
  const sp = await searchParams;
  const tab = (TABS.find(([k]) => k === sp.tab)?.[0] ?? "request") as ClosureModule;
  const rules = await getSetting("closureRules");
  const requestFields = tab === "request" ? await db.customField.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true } }) : [];

  return (
    <div className="space-y-4">
      <PageHeader title="Closure rules" description="What must be filled in or finished before a record is completed. Automation is not held back by these rules, except where one says so." />
      <nav className="flex flex-wrap gap-1 border-b border-sd-border text-sm" aria-label="Closure rule modules">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/admin/closure-rules?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label} closure rules
          </Link>
        ))}
      </nav>

      <Card className="p-5">
        <ActionForm action={saveClosureRules.bind(null, tab)} submitLabel="Save" className="space-y-6">
          {tab === "request" ? (
            <>
              <section>
                <h2 className={section}>Mandatory fields for closing a request</h2>
                <p className="mb-3 text-xs text-slate-500">
                  Resolution, closure code, category and open tasks are set under{" "}
                  <Link href="/admin/request-settings" className="text-indigo-700 hover:underline">
                    Request settings
                  </Link>
                  .
                </p>
                <Boxes name="requiredFields" fields={[...REQUEST_CLOSE_FIELDS, ...requestFields.map((f) => ({ key: `cf.${f.key}`, label: f.label }))]} checked={rules.request.requiredFields} />
              </section>
              <section className="space-y-2">
                <h2 className={section}>Other rules</h2>
                <Tick name="checklistsDone" label="All associated checklists must be completed" checked={rules.request.checklistsDone} />
                <Tick name="childrenClosed" label="All child requests must be closed" checked={rules.request.childrenClosed} />
                <Tick name="confirmAcknowledgement" label="Ask the technician to confirm the requester accepted the fix before resolving or closing" checked={rules.request.confirmAcknowledgement} />
                <Tick name="requireClosureComments" label="Mandate closure comments when closing" checked={rules.request.requireClosureComments} />
              </section>
              <section className="space-y-2">
                <h2 className={section}>RCA report</h2>
                <div className="flex flex-wrap items-center gap-2 text-[0.8667rem] text-slate-700">
                  <label htmlFor="rca">A request closes only after its RCA report is uploaded</label>
                  <select id="rca" name="rca" defaultValue={rules.request.rca} className="h-[2rem] rounded border border-sd-input px-2">
                    <option value="NONE">— Not needed —</option>
                    <option value="ALL">for every request</option>
                    <option value="INCIDENT">for incidents only</option>
                  </select>
                </div>
                <p className="text-xs text-slate-500">
                  This one holds automatic closing back too: a resolved request stays resolved until the report is there. Cancelled, merged and rejected requests need none. Requesters do not see the report on the portal.
                </p>
              </section>
              <section className="space-y-2">
                <h2 className={section}>Closing requests associated with tasks and checklists</h2>
                <div className="flex flex-wrap items-center gap-2 text-[0.8667rem] text-slate-700">
                  <span>Move the request status to</span>
                  <select name="autoComplete" aria-label="Move the request to" defaultValue={rules.request.autoComplete} className="h-[2rem] rounded border border-sd-input px-2">
                    <option value="NONE">— Do not move it —</option>
                    <option value="RESOLVED">Resolved</option>
                    <option value="CLOSED">Closed</option>
                  </select>
                  <select name="autoCompleteWhen" aria-label="When" defaultValue={rules.request.autoCompleteWhen} className="h-[2rem] rounded border border-sd-input px-2">
                    <option value="TASKS">only when all associated tasks are completed</option>
                    <option value="CHECKLISTS">only when all associated checklists are 100 % complete</option>
                    <option value="BOTH">when all tasks and all checklists are finished</option>
                  </select>
                </div>
              </section>
            </>
          ) : tab === "problem" ? (
            <>
              <section>
                <h2 className={section}>Mandatory fields for closing a problem</h2>
                <p className="mb-3 text-xs text-slate-500">Checked when the problem is resolved or closed.</p>
                <Boxes name="requiredFields" fields={PROBLEM_CLOSE_FIELDS} checked={rules.problem.requiredFields} />
              </section>
              <section className="space-y-2">
                <h2 className={section}>Mandatory rules</h2>
                <Tick name="tasksClosed" label="Associated tasks must be closed" checked={rules.problem.tasksClosed} />
                <Tick name="needChange" label="At least one change must be associated with the problem" checked={rules.problem.needChange} />
                <Tick name="changesClosed" label="Associated changes must be closed" checked={rules.problem.changesClosed} />
                <Tick name="needRequest" label="At least one request must be associated with the problem" checked={rules.problem.needRequest} />
                <Tick name="requireClosureComments" label="Mandate closure comments when closing" checked={rules.problem.requireClosureComments} />
              </section>
            </>
          ) : tab === "change" || tab === "release" ? (
            <>
              <p className="text-xs text-slate-500">
                A {tab} cannot leave a stage until these are filled in; the last stage&apos;s fields are needed to complete it. Every stage&apos;s tasks must be finished first.
              </p>
              {Object.entries(tab === "change" ? CHANGE_STAGE_FIELDS : RELEASE_STAGE_FIELDS).map(([stage, fields]) => (
                <section key={stage}>
                  <h2 className={section}>Mandatory fields for the {(tab === "change" ? CHANGE_STAGE_LABEL : RELEASE_STAGE_LABEL)[stage]} stage</h2>
                  <Boxes name={`stage.${stage}`} fields={fields} checked={(tab === "change" ? rules.change : rules.release)[stage]?.fields ?? []} />
                </section>
              ))}
            </>
          ) : tab === "purchase" ? (
            <section>
              <h2 className={section}>Mandatory fields for closing a purchase order</h2>
              <Boxes
                name="requiredFields"
                fields={[
                  { key: "requiredBy", label: "Required by" },
                  { key: "costCenter", label: "Cost center (on every line)" },
                  { key: "glCode", label: "GL code (on every line)" },
                ]}
                checked={rules.purchase.requiredFields}
              />
            </section>
          ) : (
            <section>
              <h2 className={section}>Mandatory fields for closing a task</h2>
              <p className="mb-3 text-xs text-slate-500">Applies to tasks on requests, problems, changes, releases and projects, and to standalone tasks. Only the Completed status counts as finished.</p>
              <Boxes name="requiredFields" fields={[...TASK_CLOSE_FIELDS]} checked={rules.task.requiredFields} />
            </section>
          )}
        </ActionForm>
      </Card>
    </div>
  );
}
