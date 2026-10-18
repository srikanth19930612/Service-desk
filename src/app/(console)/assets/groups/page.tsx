import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Card, PageHeader, Table, Td } from "@/components/ui";
import { loadAssetOptions } from "@/lib/assets/options";
import { groupsWithCounts } from "@/lib/assets/groups";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { saveGroupAction } from "./actions";
import { GroupForm } from "./group-form";

export default async function AssetGroupsPage() {
  const user = await requireUser();
  if (!assetWhereFor(user, "view")) redirect("/forbidden");
  const groups = await groupsWithCounts(user);
  return (
    <div className="space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <PageHeader title="Asset groups" description="Named sets of assets. Static groups hold the assets you add from the asset list; dynamic groups hold every asset meeting their conditions." />
      <Table head={["Group", "Assets", "About"]} empty="No groups yet.">
        {groups.map((g) => (
          <tr key={g.id}>
            <Td>
              <Link href={`/assets/groups/${g.id}`} className="font-medium text-indigo-700 hover:underline">
                {g.name}
              </Link>
              {g.kind === "DYNAMIC" ? (
                <span className="ml-2">
                  <Badge color="#7c3aed">Dynamic</Badge>
                </span>
              ) : null}
            </Td>
            <Td className="tabular-nums">{g.count}</Td>
            <Td className="text-slate-600">{g.description ?? ""}</Td>
          </tr>
        ))}
      </Table>
      {can(user, "assets", "edit") ? (
        <Card className="max-w-xl p-4">
          <h2 className="mb-2 font-semibold">New group</h2>
          <GroupForm action={saveGroupAction.bind(null, null)} values={{}} options={await loadAssetOptions()} submitLabel="Create group" />
        </Card>
      ) : null}
    </div>
  );
}
