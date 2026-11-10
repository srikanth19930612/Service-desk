// The reference's "Access level" (Private / Public / Shared) and, for Shared, "Share with":
// all technicians, technician groups and user groups. "Share with" shows only while Shared is
// picked (a CSS :has() rule, so it works before any script loads).
import { Lock, Globe, Users } from "lucide-react";
import { FieldError } from "@/components/action-form";
import { Checkbox } from "@/components/ui";

type Group = { id: string; name: string };

export function AnnouncementAccessFields({
  idPrefix,
  options,
  access = "PRIVATE",
  shares = { shareAllTechnicians: true, technicianGroupIds: [], userGroupIds: [] },
}: {
  idPrefix: string;
  options: { technicianGroups: Group[]; userGroups: Group[] };
  access?: "PRIVATE" | "PUBLIC" | "SHARED";
  /** Shared targets; a new announcement starts with all technicians ticked, as in the reference. */
  shares?: { shareAllTechnicians: boolean; technicianGroupIds: string[]; userGroupIds: string[] };
}) {
  const levels = [
    { value: "PRIVATE", label: "Private", hint: "Only technicians can view this announcement.", icon: <Lock className="h-3.5 w-3.5 text-red-600" aria-hidden /> },
    { value: "PUBLIC", label: "Public", hint: "Technicians and requesters in the portal.", icon: <Globe className="h-3.5 w-3.5 text-sky-600" aria-hidden /> },
    { value: "SHARED", label: "Shared", hint: "Only the groups picked below.", icon: <Users className="h-3.5 w-3.5 text-amber-600" aria-hidden /> },
  ] as const;
  return (
    <div className="group/access space-y-2">
      <fieldset>
        <legend className="text-[0.8667rem] font-medium text-sd-text">Access level</legend>
        <div className="mt-1 flex flex-wrap gap-4">
          {levels.map((l) => (
            <label key={l.value} className="flex items-center gap-1.5 text-[0.8667rem] text-slate-700" title={l.hint}>
              <input type="radio" name="access" value={l.value} defaultChecked={access === l.value} className="h-4 w-4 accent-indigo-600" />
              {l.icon}
              {l.label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-[0.8rem] text-sd-muted">Private: only technicians. Public: the portal too. Shared: only the groups you pick.</p>
        <FieldError name="access" />
      </fieldset>
      <fieldset id={`${idPrefix}-share`} className="hidden rounded border border-sd-border p-3 group-has-[input[name=access][value=SHARED]:checked]/access:block">
        <legend className="px-1 text-[0.8667rem] font-medium text-sd-text">Share with</legend>
        <Checkbox name="shareAllTechnicians" label="All technicians" defaultChecked={shares.shareAllTechnicians} />
        {options.technicianGroups.length ? (
          <div className="mt-2">
            <p className="text-[0.8rem] font-medium text-sd-muted">Technician groups</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {options.technicianGroups.map((g) => (
                <Checkbox key={g.id} name="shareTechnicianGroup" value={g.id} label={g.name} defaultChecked={shares.technicianGroupIds.includes(g.id)} />
              ))}
            </div>
          </div>
        ) : null}
        {options.userGroups.length ? (
          <div className="mt-2">
            <p className="text-[0.8rem] font-medium text-sd-muted">User groups</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {options.userGroups.map((g) => (
                <Checkbox key={g.id} name="shareUserGroup" value={g.id} label={g.name} defaultChecked={shares.userGroupIds.includes(g.id)} />
              ))}
            </div>
          </div>
        ) : null}
        <FieldError name="shareWith" />
      </fieldset>
    </div>
  );
}
