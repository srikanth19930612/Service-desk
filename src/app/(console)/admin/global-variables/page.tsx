import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ButtonLink, Card, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { globalPlaceholder, MAX_GLOBAL_VARIABLES } from "@/lib/automation/global-variables";
import { globalGroupsForAdmin } from "@/lib/automation/global-variables-data";
import { canSealSecrets } from "@/lib/secret-box";
import { deleteGlobalGroup, saveGlobalGroup } from "./actions";

/**
 * Phase 246: the reference's Global variables (Setup > Developer space): groups of named values, up
 * to ten a group, that webhook actions use as {{global.<group>.<name>}}.
 */
export default async function GlobalVariablesPage({ searchParams }: PageProps<"/admin/global-variables">) {
  await requireAdmin("admin.automation");
  const sp = await searchParams;
  const groups = await globalGroupsForAdmin();
  const editing = typeof sp.group === "string" ? (sp.group === "new" ? "new" : groups.find((g) => g.id === sp.group)) : undefined;
  const group = editing && editing !== "new" ? editing : null;
  const rows = group ? [...group.variables, ...Array.from({ length: MAX_GLOBAL_VARIABLES - group.variables.length }, () => ({ name: "", value: "", unreadable: false }))] : Array.from({ length: MAX_GLOBAL_VARIABLES }, () => ({ name: "", value: "", unreadable: false }));

  return (
    <div>
      <PageHeader
        title="Global variables"
        description="Named values, such as API keys, that webhook actions use in their URL, parameters and headers as {{global.Group.Name}}, so a key is kept in one place. Up to ten in a group."
        actions={editing ? null : <ButtonLink href="/admin/global-variables?group=new">New group</ButtonLink>}
      />
      <p className="mb-4 max-w-3xl text-sm text-slate-500">
        {canSealSecrets() ? "Values are kept sealed and opened only to make a call or to show them here." : "Values are kept as typed: set SETTINGS_SECRET_KEY on the server to keep them sealed."} Keys belong in headers: a webhook&apos;s call log keeps header values sealed, but its URL and parameters as they were sent.
      </p>

      {editing ? (
        <Card className="mb-6 max-w-3xl p-4">
          <h2 className="mb-3 text-sm font-semibold">{group ? `Edit ${group.name}` : "New group"}</h2>
          <ActionForm action={saveGlobalGroup.bind(null, group?.id ?? null)} submitLabel="Save" className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" name="name" hint="A letter, then letters, digits or underscores.">
                <Input name="name" defaultValue={group?.name ?? ""} required maxLength={50} autoComplete="off" />
                <FieldError name="name" />
              </Field>
              <Field label="Description" name="description">
                <Input name="description" defaultValue={group?.description ?? ""} maxLength={500} />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-1 text-[0.8125rem] font-semibold text-sd-text">Variables</legend>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-3 gap-y-1.5 text-xs text-sd-muted">
                <span aria-hidden>Name</span>
                <span aria-hidden>Value</span>
                {rows.map((v, i) => (
                  <div key={i} className="contents">
                    <Input name="varName" id={`var-name-${i}`} aria-label={`Variable ${i + 1} name`} defaultValue={v.name} maxLength={50} autoComplete="off" spellCheck={false} />
                    <Input
                      name="varValue"
                      id={`var-value-${i}`}
                      aria-label={`Variable ${i + 1} value`}
                      defaultValue={v.value}
                      placeholder={v.unreadable ? "Cannot be read: enter it again" : undefined}
                      maxLength={2000}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                ))}
              </div>
              <FieldError name="variables" />
            </fieldset>
            <Link href="/admin/global-variables" className="mr-4 text-sm text-indigo-700 hover:underline">
              Cancel
            </Link>
          </ActionForm>
        </Card>
      ) : null}

      <Table head={["Group", "Description", "Variables", ""]} empty="No global variables yet.">
        {groups.map((g) => (
          <tr key={g.id}>
            <Td className="font-medium">{g.name}</Td>
            <Td className="text-slate-600">{g.description ?? ""}</Td>
            <Td>
              <ul className="space-y-0.5">
                {g.variables.map((v) => (
                  <li key={v.name}>
                    <code className="rounded bg-slate-100 px-1 text-xs">{globalPlaceholder(g.name, v.name)}</code>
                    {v.unreadable ? <span className="ml-2 text-xs text-red-700">cannot be read</span> : null}
                  </li>
                ))}
              </ul>
            </Td>
            <Td>
              <div className="flex gap-2">
                <Link href={`/admin/global-variables?group=${g.id}`} className="text-sm text-indigo-700 hover:underline">
                  Edit
                </Link>
                <ConfirmButton action={deleteGlobalGroup.bind(null, g.id)} label="Delete" variant="ghost" confirm={`Delete the group ${g.name}? Webhooks that use its variables will be refused.`} ariaLabel={`Delete ${g.name}`} />
              </div>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
