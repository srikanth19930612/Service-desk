import Link from "next/link";
import { ConfirmButton } from "@/components/action-form";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { accessLevel, cleanWidgets, inPageOrder, PORTAL_WIDGETS } from "@/lib/portal-pages";
import { clearDefaultPortalPage, copyPortalPage, deletePortalPage, setDefaultPortalPage, togglePortalPage } from "./actions";

/** Phase 344: the portal's home pages, after the reference's Requester Portal Customization. */
export default async function PortalPagesAdmin() {
  await requireAdmin("admin.portal");
  const [rows, groups, customers] = await Promise.all([
    db.portalPage.findMany(),
    db.userGroup.findMany({ select: { id: true, name: true } }),
    db.customer.findMany({ select: { id: true, name: true } }),
  ]);
  const pages = inPageOrder(rows);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const customerName = new Map(customers.map((c) => [c.id, c.name]));
  const hasDefault = pages.some((p) => p.isDefault && p.isActive);

  return (
    <div>
      <PageHeader
        title="Portal home pages"
        description="Home pages for the self-service portal. A requester gets the first page, in this order, shared with one of their user groups or with their customer; otherwise the default page; otherwise the standard home. Widgets still follow the portal settings: a widget whose tab is hidden does not show."
        actions={
          <Link href="/admin/portal-pages/new" className="inline-flex h-9 items-center rounded-md bg-indigo-600 px-3 text-sm font-semibold text-white hover:bg-indigo-700">
            New page
          </Link>
        }
      />
      {!hasDefault ? (
        <p className="mb-4 text-sm text-sd-muted">
          No default page is switched on, so requesters no page is shared with see the standard home.
        </p>
      ) : null}
      <Table head={["Page", "Who gets it", "Widgets", "Order", "Status", ""]}>
        {pages.length === 0 ? (
          <tr>
            <Td colSpan={6} className="text-slate-500">
              No home pages yet: everyone sees the standard home.
            </Td>
          </tr>
        ) : null}
        {pages.map((p) => {
          const level = accessLevel(p);
          const widgets = cleanWidgets(p.widgets);
          return (
            <tr key={p.id} data-page={p.name}>
              <Td>
                <Link href={`/admin/portal-pages/${p.id}`} className="font-medium text-indigo-700 hover:underline">
                  {p.name}
                </Link>
                {p.description ? <div className="text-xs text-sd-muted">{p.description}</div> : null}
              </Td>
              <Td className="text-slate-600">
                {level === "all" ? (
                  <Badge color="#4f46e5">All users (default)</Badge>
                ) : level === "groups" ? (
                  [...p.userGroupIds.map((g) => groupName.get(g) ?? "(removed group)"), ...p.customerIds.map((c) => customerName.get(c) ?? "(removed customer)")].join(", ")
                ) : (
                  <span className="text-sd-muted">No one (nothing chosen)</span>
                )}
              </Td>
              <Td className="text-slate-600">{widgets.length ? widgets.map((w) => PORTAL_WIDGETS[w]).join(", ") : "None"}</Td>
              <Td>{p.sortOrder}</Td>
              <Td>{p.isActive ? <Badge color="#16a34a">On</Badge> : <Badge color="#94a3b8">Off</Badge>}</Td>
              <Td>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/portal?page=${p.id}`} className="text-sm text-indigo-700 hover:underline" target="_blank">
                    Preview
                  </Link>
                  <ConfirmButton action={togglePortalPage.bind(null, p.id)} label={p.isActive ? "Switch off" : "Switch on"} variant="ghost" />
                  {p.isDefault ? (
                    <ConfirmButton
                      action={clearDefaultPortalPage.bind(null, p.id)}
                      label="Not default"
                      variant="ghost"
                      confirm={`Stop "${p.name}" being the default? It then reaches no one until you share it with user groups or customers.`}
                    />
                  ) : (
                    <ConfirmButton
                      action={setDefaultPortalPage.bind(null, p.id)}
                      label="Set as default"
                      variant="ghost"
                      confirm={`Make "${p.name}" the default page? Everyone without a page of their own gets it, and its user groups and customers are cleared.`}
                    />
                  )}
                  <ConfirmButton action={copyPortalPage.bind(null, p.id)} label="Copy" variant="ghost" />
                  <ConfirmButton action={deletePortalPage.bind(null, p.id)} label="Delete" variant="ghost" confirm={`Delete the page "${p.name}"?`} />
                </div>
              </Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
