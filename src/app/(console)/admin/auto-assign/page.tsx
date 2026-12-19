import { ActionForm, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { Checkbox, Field, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues } from "@/lib/requests/criteria-chosen";
import { getSetting } from "@/lib/settings";
import { saveAutoAssign } from "./actions";

export default async function AutoAssignPage() {
  await requireAdmin("admin.automation");
  const [s, options] = await Promise.all([getSetting("autoAssign"), loadRequestOptions()]);
  return (
    <div>
      <PageHeader
        title="Technician auto-assign"
        description="Assign new requests that have a group but no technician to a member of that group."
      />
      <ActionForm action={saveAutoAssign} className="max-w-3xl space-y-5">
        <Checkbox name="enabled" label="Turn on auto-assign" defaultChecked={s.enabled} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Apply to" name="appliesTo">
            <Select
              name="appliesTo"
              options={[
                { value: "BOTH", label: "Incidents and service requests" },
                { value: "INCIDENT", label: "Incidents only" },
              ]}
              defaultValue={s.appliesTo}
            />
          </Field>
          <Field label="How to pick" name="model">
            <Select
              name="model"
              options={[
                { value: "ROUND_ROBIN", label: "Round robin (take turns)" },
                { value: "LOAD_BALANCING", label: "Load balancing (fewest open requests)" },
              ]}
              defaultValue={s.model}
            />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox name="onCreate" label="When a request is created" defaultChecked={s.onCreate} />
          <Checkbox name="onUpdate" label="When a request moves to a new group" defaultChecked={s.onUpdate} />
        </div>
        <Checkbox name="considerAvailability" label="Skip technicians who are on leave (see Technician leave)" defaultChecked={s.considerAvailability} />
        <Field label="Never auto-assign to" name="excludeTechnicianIds" hint="Click each one you want; click again to take it off.">
          <select id="excludeTechnicianIds" name="excludeTechnicianIds" multiple defaultValue={s.excludeTechnicianIds} className="mt-1 block h-32 w-full rounded-md border border-slate-300 px-2 py-1 text-sm">
            {options.technician.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <div>
          <h2 className="mb-2 text-sm font-medium">Do not auto-assign requests matching</h2>
          <CriteriaEditor name="excludeCriteria" initial={s.excludeCriteria} options={await withChosenValues(options, s.excludeCriteria)} customFields={await criteriaCustomFields()} />
          <FieldError name="excludeCriteria" />
        </div>
      </ActionForm>
    </div>
  );
}
