import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { groupsWithCounts } from "@/lib/assets/groups";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { saveGroupAction } from "./actions";

export default async function AssetGroupsPage() {
  const user = await requireUser();
  if (!assetWhereFor(user, "view")) redirect("/forbidden");
  const groups = await groupsWithCounts(user);
  return (
    <div className="space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <PageHeader title="Asset groups" description="Named sets of assets, such as Finance laptops or Meeting room screens. Add assets from the asset list with the bulk actions." />
      <Table head={["Group", "Assets", "About"]} empty="No groups yet.">
        {groups.map((g) => (
          <tr key={g.id}>
            <Td>
              <Link href={`/assets/groups/${g.id}`} className="font-medium text-indigo-700 hover:underline">
                {g.name}
              </Link>
            </Td>
            <Td className="tabular-nums">{g.count}</Td>
            <Td className="text-slate-600">{g.description ?? ""}</Td>
          </tr>
        ))}
      </Table>
      {can(user, "assets", "edit") ? (
        <Card className="max-w-xl p-4">
          <h2 className="mb-2 font-semibold">New group</h2>
          <ActionForm action={saveGroupAction.bind(null, null)} submitLabel="Create group" className="space-y-3">
            <Field label="Group name" name="name">
              <Input name="name" maxLength={120} />
              <FieldError name="name" />
            </Field>
            <Field label="About this group" name="description">
              <Input name="description" maxLength={1000} />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
