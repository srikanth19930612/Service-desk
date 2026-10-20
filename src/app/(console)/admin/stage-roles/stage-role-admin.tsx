// The Setup screens for change roles and release roles: a list, and a form with the stage grid.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Field, Input, PageHeader, Table, Td, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { loadStageRoles, MODULE_INFO, normalizeStagePermissions, type StageModuleKey } from "@/lib/stage-roles";
import { deleteStageRole, saveStageRole } from "./actions";

const TITLES = {
  CHANGE: { list: "Change roles", one: "change role", noun: "change", base: "/admin/change-roles" },
  RELEASE: { list: "Release roles", one: "release role", noun: "release", base: "/admin/release-roles" },
} as const;

const PLAYED_BY = { ALL_USERS: "All users", TECHNICIANS: "Technicians only" } as const;

/** Which stages a role may do something on, in a few words. */
function summary(module: StageModuleKey, perms: ReturnType<typeof normalizeStagePermissions>, what: "edit" | "approve") {
  const stages = MODULE_INFO[module].stages.filter((s) => perms[s.key]?.[what]);
  if (!stages.length) return "—";
  if (stages.length === MODULE_INFO[module].stages.length) return "Every stage";
  return stages.map((s) => s.label).join(", ");
}

export async function StageRoleList({ module }: { module: StageModuleKey }) {
  const t = TITLES[module];
  const [roles, counts] = await Promise.all([
    loadStageRoles(module),
    db.stageRole.findMany({ where: { module }, select: { id: true, _count: { select: { changeHolders: true, releaseHolders: true } } } }),
  ]);
  const held = new Map(counts.map((c) => [c.id, c._count.changeHolders + c._count.releaseHolders]));
  return (
    <div>
      <PageHeader
        title={t.list}
        description={`Who does what on a ${t.noun}, stage by stage. A person holding a role may edit the stages it allows and sign off the stages it approves; a stage with someone in an approving role waits for their sign-off before it moves on. People with edit rights over every ${t.noun} in Setup are not limited by roles.`}
        actions={<ButtonLink href={`${t.base}/new`}>New {t.one}</ButtonLink>}
      />
      <Table head={["Role", "Played by", "Edits", "Approves", "", ""]}>
        {roles.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`${t.base}/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
            </Td>
            <Td className="whitespace-nowrap">{PLAYED_BY[r.playedBy]}</Td>
            <Td>{summary(module, r.permissions, "edit")}</Td>
            <Td>{summary(module, r.permissions, "approve")}</Td>
            <Td className="tabular-nums">{r.systemKey ? null : `${held.get(r.id) ?? 0} held`}</Td>
            <Td className="space-x-1 whitespace-nowrap">
              {r.systemKey ? <Badge>Built-in</Badge> : null}
              {r.isActive ? null : <Badge>Inactive</Badge>}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export async function StageRoleForm({ module, id }: { module: StageModuleKey; id: string }) {
  const t = TITLES[module];
  const isNew = id === "new";
  const role = isNew ? null : await db.stageRole.findUnique({ where: { id } });
  if (!isNew && (!role || role.module !== module)) notFound();
  const perms = normalizeStagePermissions(module, role?.permissions ?? Object.fromEntries(MODULE_INFO[module].stages.map((s) => [s.key, { view: true }])));
  const builtin = Boolean(role?.systemKey);
  return (
    <div>
      <PageHeader
        back={{ href: t.base, label: t.list }}
        title={isNew ? `New ${t.one}` : role!.name}
        description={builtin ? "Built-in role: it can be renamed and its permissions changed, but not deleted. Who plays it is set by the field on the record." : undefined}
        actions={role && !builtin ? <ConfirmButton action={deleteStageRole.bind(null, module, role.id)} label="Delete" variant="danger" confirm="Delete this role?" /> : null}
      />
      <ActionForm action={saveStageRole.bind(null, module, role?.id ?? null)} submitLabel={isNew ? "Add role" : "Save role"} className="max-w-4xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role name" name="name">
            <Input name="name" defaultValue={role?.name} required maxLength={100} />
            <FieldError name="name" />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={role?.description ?? ""} />
          </Field>
          {role ? (
            <div className="text-sm">
              <span className="block font-medium text-sd-muted">Field key</span>
              <code className="text-sd-text">{role.key}</code>
            </div>
          ) : null}
        </div>

        {builtin ? (
          <p className="text-sm text-sd-text">Played by: {PLAYED_BY[role!.playedBy]}</p>
        ) : (
          <fieldset className="space-y-1">
            <legend className="text-sm font-semibold text-sd-title">This role will be played by</legend>
            {(["ALL_USERS", "TECHNICIANS"] as const).map((v) => (
              <label key={v} className="mr-4 inline-flex items-center gap-2 text-sm">
                <input type="radio" name="playedBy" value={v} defaultChecked={(role?.playedBy ?? "TECHNICIANS") === v} />
                {PLAYED_BY[v]}
              </label>
            ))}
            <p className="text-xs text-sd-muted">People who are not technicians sign off their stages from My approvals.</p>
          </fieldset>
        )}

        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-semibold text-sd-title">Access permissions</legend>
          <div className="overflow-x-auto rounded-lg border border-sd-border bg-white">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-sd-muted">
                <tr>
                  <th className="px-3 py-2">Stages</th>
                  {(["View", "Edit", "Approve"] as const).map((h) => (
                    <th key={h} className="px-3 py-2 text-center font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {MODULE_INFO[module].stages.map((s) => (
                  <tr key={s.key}>
                    <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap">
                      {s.label}
                    </th>
                    {(["view", "edit", "approve"] as const).map((op) => (
                      <td key={op} className="px-3 py-2 text-center">
                        {module === "CHANGE" && s.key === "cab" && op === "approve" && role?.systemKey !== "cab" ? (
                          <span className="text-xs text-sd-muted" title="The CAB decides this stage by vote.">
                            CAB
                          </span>
                        ) : (
                          <input type="checkbox" name={`${s.key}.${op}`} defaultChecked={perms[s.key][op]} aria-label={`${s.label}: ${op}`} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-sd-muted">Edit and Approve include View. Approve on a stage makes it wait for the holder&apos;s sign-off before it moves on.</p>
        </fieldset>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="editEarlier" defaultChecked={role?.editEarlier ?? false} />
          Allow editing earlier stages until the {t.noun} is approved{module === "CHANGE" ? " by the CAB" : ""}
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Sort order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={role?.sortOrder ?? 0} />
          </Field>
          {builtin ? null : (
            <label className="flex items-center gap-2 self-end text-sm">
              <input type="checkbox" name="isActive" defaultChecked={role?.isActive ?? true} />
              Active (inactive roles stay with the records that have them but cannot be given)
            </label>
          )}
        </div>
      </ActionForm>
    </div>
  );
}
