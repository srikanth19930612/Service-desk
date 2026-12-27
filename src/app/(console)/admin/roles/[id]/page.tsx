import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isSetupRight, MODULES } from "@/lib/permissions";
import { deleteRole, saveRole } from "../actions";

const ACTIONS = [...new Set(Object.values(MODULES).flat())];
const SCOPE_OPTIONS = [
  { value: "", label: "—" },
  { value: "OWN", label: "Own" },
  { value: "GROUP", label: "Group" },
  { value: "SITE", label: "Site" },
  { value: "ALL", label: "All" },
];
const MODULE_LABELS: Record<string, string> = {
  "admin.organization": "Admin: organization",
  "admin.users": "Admin: users & roles",
  "admin.helpdesk": "Admin: helpdesk settings",
  "admin.automation": "Admin: SLA & automation",
  "admin.templates": "Admin: templates & forms",
  "admin.portal": "Admin: portal settings",
  "admin.data": "Admin: data & audit",
  passwords: "Passwords (vault)",
};

export default async function RoleEdit({ params }: PageProps<"/admin/roles/[id]">) {
  await requireAdmin("admin.users");
  const { id } = await params;
  const isNew = id === "new";
  const role = isNew ? null : await db.role.findUnique({ where: { id }, include: { permissions: true } });
  if (!isNew && !role) notFound();
  const readOnly = role?.isSystem ?? false;
  const scopeOf = (module: string, action: string) =>
    // A right on Setup below "All", kept from before Phase 502, gives nothing and reads as none.
    role?.permissions.find((p) => p.module === module && p.action === action && !(isSetupRight(module) && p.scope !== "ALL"))?.scope ?? "";

  return (
    <div>
      <PageHeader back={{ href: "/admin/roles", label: "Roles" }}
        title={isNew ? "New role" : role!.name}
        description={readOnly ? "System role: shown read-only. Copy its settings into a new role to customise." : undefined}
        actions={
          !isNew && !readOnly ? (
            <ConfirmButton action={deleteRole.bind(null, id)} label="Delete" variant="danger" confirm="Delete this role?" />
          ) : null
        }
      />
      <ActionForm action={saveRole.bind(null, isNew ? null : id)} className="space-y-6" hideSubmit={readOnly}>
        {/* min-w-0: a fieldset never shrinks below its content by default, which pushed the page wide on phones. */}
        <fieldset disabled={readOnly} className="min-w-0 space-y-4">
          <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
            <Field label="Name" name="name">
              <Input name="name" defaultValue={role?.name} required />
              <FieldError name="name" />
            </Field>
            <Field label="Description" name="description">
              <Textarea name="description" rows={1} defaultValue={role?.description ?? undefined} />
            </Field>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full text-sm">
              <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
                <tr>
                  <th className="px-3 py-2">Module</th>
                  {ACTIONS.map((a) => (
                    <th key={a} className="px-2 py-2 text-center">
                      {a}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.entries(MODULES).map(([module, actions]) => (
                  <tr key={module}>
                    <td className="px-3 py-2 font-medium whitespace-nowrap">{MODULE_LABELS[module] ?? module}</td>
                    {ACTIONS.map((a) => (
                      <td key={a} className="px-2 py-1 text-center">
                        {(actions as readonly string[]).includes(a) ? (
                          <select
                            name={`perm:${module}:${a}`}
                            defaultValue={scopeOf(module, a)}
                            aria-label={`${module} ${a}`}
                            className="rounded border border-slate-300 px-1 py-0.5 text-xs"
                          >
                            {SCOPE_OPTIONS.filter((o) => !isSetupRight(module) || o.value === "" || o.value === "ALL").map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Scope limits which records an action applies to: Own (their own or assigned to them), Group (their technician
            groups), Site (their sites), All. Admin areas are Setup, which is about the whole desk: they only use “manage”, for All or not at all.
          </p>
        </fieldset>
      </ActionForm>
    </div>
  );
}
