// What the console's "New" menu offers: each entry only when the person may create that record.
import type { CurrentUser } from "@/lib/auth/user-context";
import { scopeFor } from "@/lib/permissions";

export type QuickCreateItem = { href: string; label: string };

const ITEMS: { href: string; label: string; module: string; action: string }[] = [
  { href: "/requests/new", label: "Request", module: "requests", action: "create" },
  { href: "/problems/new", label: "Problem", module: "problems", action: "create" },
  { href: "/changes/new", label: "Change", module: "changes", action: "create" },
  { href: "/releases/new", label: "Release", module: "releases", action: "create" },
  { href: "/solutions/new", label: "Solution", module: "solutions", action: "create" },
  { href: "/assets/new", label: "Asset", module: "assets", action: "create" },
  { href: "/assets/software/licenses/new", label: "Software licence", module: "assets", action: "edit" },
  { href: "/cmdb/new", label: "Configuration item", module: "assets", action: "create" },
  { href: "/assets/consumables/new", label: "Consumable", module: "assets", action: "create" },
  { href: "/contracts/new", label: "Contract", module: "contracts", action: "create" },
  { href: "/purchases/new", label: "Purchase order", module: "purchases", action: "create" },
  { href: "/projects/new", label: "Project", module: "projects", action: "create" },
  { href: "/maintenance?new=1", label: "Maintenance schedule", module: "maintenance", action: "edit" },
  { href: "/reports/new", label: "Report", module: "reports", action: "create" },
  { href: "/reminders", label: "Reminder", module: "requests", action: "view" },
  { href: "/activities/new", label: "Activity", module: "requests", action: "view" },
  { href: "/admin/users/new?type=REQUESTER", label: "Requester", module: "admin.users", action: "manage" },
  { href: "/admin/users/new?type=TECHNICIAN", label: "Technician", module: "admin.users", action: "manage" },
];

export function quickCreateItems(user: Pick<CurrentUser, "grants">): QuickCreateItem[] {
  return ITEMS.filter((i) => scopeFor(user.grants, i.module, i.action) !== null).map(({ href, label }) => ({ href, label }));
}
