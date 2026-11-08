import { FieldError } from "@/components/action-form";
import { Field, Select } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { customRoleHolders } from "@/lib/stage-roles";

type Opt = { value: string; label: string };

/**
 * A field per custom change or release role (Setup > Change roles / Release roles): a
 * technician list for technicians-only roles, a person picker for roles anyone may play.
 * Shown to people who may assign work; for others the form leaves the roles alone.
 */
export function CustomRoleFields({ roles, technicians, canAssign }: { roles: Awaited<ReturnType<typeof customRoleHolders>>; technicians: Opt[]; canAssign: boolean }) {
  if (!canAssign || !roles.length) return null;
  return (
    <>
      <input type="hidden" name="rolesPresent" value="1" />
      {roles.map((r) => {
        const name = `role:${r.id}`;
        if (r.playedBy === "ALL_USERS") {
          return (
            <div key={r.id} className="field">
              <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">{r.name}</span>
              <div className="field-control min-w-0">
                <UserPicker name={name} initial={r.holder} label={r.name} />
                <FieldError name={name} />
              </div>
            </div>
          );
        }
        // Keep a holder who is no longer a listed technician choosable, so saving does not drop them.
        const opts = r.holder && !technicians.some((t) => t.value === r.holder!.id) ? [...technicians, { value: r.holder.id, label: r.holder.name }] : technicians;
        return (
          <Field key={r.id} label={r.name} name={name}>
            <Select name={name} options={opts} placeholder="— Select —" defaultValue={r.holder?.id ?? ""} />
            <FieldError name={name} />
          </Field>
        );
      })}
    </>
  );
}
