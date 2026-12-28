// Admin navigation. `module` is the permission required to see the section. Plain data and
// pure helpers: the Setup layout, the Setup home and the Setup bar all read it.

/**
 * A Setup page; `short` is its name where space is tight (the tree, the tabs, the breadcrumb).
 * `wholeDesk` (Phase 510): only for administrators of the whole desk, not of some sites; the page checks it too.
 */
export type SetupLink = { href: string; label: string; short?: string; wholeDesk?: true };
/** A group of Setup pages as the pages show it (without the permission). */
export type SetupGroup = { title: string; links: SetupLink[] };

export const ADMIN_SECTIONS: (SetupGroup & { module: string })[] = [
  {
    title: "Organization",
    module: "admin.organization",
    links: [
      { href: "/admin/instance", label: "Instance settings" },
      { href: "/admin/lookups/regions", label: "Regions" },
      { href: "/admin/customers", label: "Customers" },
      { href: "/admin/sites", label: "Sites" },
      { href: "/admin/departments", label: "Departments" },
      { href: "/admin/operational-hours", label: "Operational hours" },
      { href: "/admin/holidays", label: "Holiday groups" },
      { href: "/admin/currencies", label: "Currencies" },
      { href: "/admin/org-roles", label: "Organization roles" },
      { href: "/admin/appearance", label: "Appearance and navigation" },
    ],
  },
  {
    title: "Users & permissions",
    module: "admin.users",
    links: [
      { href: "/admin/users?type=TECHNICIAN", label: "Technicians" },
      { href: "/admin/api-keys", label: "API keys" },
      { href: "/admin/users?type=REQUESTER", label: "Requesters" },
      { href: "/admin/roles", label: "Roles" },
      { href: "/admin/technician-groups", label: "Technician groups" },
      { href: "/admin/user-groups", label: "User groups" },
      { href: "/admin/sign-in", label: "Sign in with Microsoft" },
      { href: "/admin/two-factor", label: "Two-factor sign-in" },
      { href: "/admin/sign-in-rules", label: "Sign-in and file rules" },
      // Phase 510: named here whether the vault is on or off; Passwords itself is in the menu only once it is on.
      { href: "/admin/password-manager", label: "Password manager", wholeDesk: true },
      { href: "/admin/access-review", label: "Access review" },
      { href: "/admin/privacy", label: "Privacy settings" },
    ],
  },
  {
    title: "Mail settings",
    module: "admin.helpdesk",
    links: [
      { href: "/admin/mail-server", label: "Mail server settings" },
      { href: "/admin/mail-addresses", label: "Mail addresses" },
    ],
  },
  {
    title: "Layouts",
    module: "admin.helpdesk",
    links: [
      { href: "/admin/request-layout", label: "Request details page" },
      // Phase 369's standard dashboard layouts, given a Setup entry in Phase 380.
      { href: "/admin/dashboards", label: "Dashboards" },
      { href: "/admin/dashboards/alerts", label: "Dashboard alerts" },
    ],
  },
  {
    title: "Helpdesk",
    module: "admin.helpdesk",
    links: [
      { href: "/admin/categories", label: "Categories" },
      { href: "/admin/lookups/statuses", label: "Statuses" },
      { href: "/admin/life-cycles", label: "Life cycles (requests, problems, assets)", short: "Life cycles" },
      { href: "/admin/lookups/priorities", label: "Priorities" },
      { href: "/admin/priority-matrix", label: "Priority matrix" },
      { href: "/admin/lookups/impacts", label: "Impact" },
      { href: "/admin/lookups/urgencies", label: "Urgency" },
      { href: "/admin/lookups/levels", label: "Levels" },
      { href: "/admin/lookups/modes", label: "Modes" },
      { href: "/admin/lookups/request-types", label: "Request types" },
      { href: "/admin/lookups/closure-codes", label: "Closure codes" },
      // Phase 443: here, not in Automation, as the page asks for the Helpdesk right.
      { href: "/admin/closure-rules", label: "Closure rules" },
      { href: "/admin/lookups/task-types", label: "Task types" },
      { href: "/admin/lookups/worklog-types", label: "Worklog types" },
      { href: "/admin/custom-fields", label: "Additional request fields" },
      {
        href: "/admin/record-fields",
        label: "Additional fields on other records (problems, changes, releases, assets, CIs, projects, contracts, orders, solutions, tasks, licences)",
        short: "Other record fields",
      },
      { href: "/admin/request-settings", label: "Request settings" },
      { href: "/admin/maintenance-settings", label: "Maintenance settings" },
    ],
  },
  {
    title: "Problems, changes & releases",
    module: "admin.helpdesk",
    links: [
      { href: "/admin/itsm-settings", label: "Settings" },
      { href: "/admin/lookups/problem-closure-codes", label: "Problem closure codes" },
      { href: "/admin/lookups/change-types", label: "Change types" },
      { href: "/admin/lookups/change-risks", label: "Change risks" },
      { href: "/admin/lookups/change-reasons", label: "Reasons for change" },
      { href: "/admin/lookups/change-closure-codes", label: "Change closure codes" },
      { href: "/admin/lookups/downtime-types", label: "Downtime types" },
      { href: "/admin/change-statuses", label: "Change stages and statuses" },
      { href: "/admin/change-roles", label: "Change roles" },
      { href: "/admin/change-workflows", label: "Change workflows" },
      { href: "/admin/change-templates", label: "Change templates" },
      { href: "/admin/release-templates", label: "Release templates" },
      { href: "/admin/cabs", label: "Change advisory boards" },
      { href: "/admin/change-windows", label: "Freeze and maintenance windows" },
      { href: "/admin/release-statuses", label: "Release stages and statuses" },
      { href: "/admin/release-roles", label: "Release roles" },
      { href: "/admin/lookups/release-closure-codes", label: "Release closure codes" },
      { href: "/admin/lookups/release-types", label: "Release types" },
    ],
  },
  {
    title: "Assets & CMDB",
    module: "admin.assets",
    links: [
      { href: "/admin/asset-settings", label: "Asset settings" },
      { href: "/admin/lookups/product-types", label: "Product types" },
      { href: "/admin/lookups/products", label: "Products" },
      { href: "/admin/lookups/manufacturers", label: "Manufacturers" },
      { href: "/admin/lookups/vendors", label: "Vendors" },
      { href: "/admin/lookups/asset-states", label: "Asset states" },
      { href: "/admin/lookups/software", label: "Software titles" },
      { href: "/admin/lookups/software-categories", label: "Software categories" },
      { href: "/admin/lookups/license-types", label: "Software licence types" },
      { href: "/admin/lookups/ci-types", label: "CI types" },
      { href: "/admin/lookups/ci-states", label: "CI states" },
      { href: "/admin/lookups/relationship-types", label: "Relationship types" },
      { href: "/admin/lookups/contract-types", label: "Contract types" },
      { href: "/admin/lookups/cost-centers", label: "Cost centres" },
      { href: "/admin/lookups/gl-codes", label: "GL codes" },
      { href: "/admin/lookups/service-types", label: "Service types" },
      { href: "/admin/lookups/services", label: "Services" },
      { href: "/admin/operations-settings", label: "Contract, purchase and project settings", short: "Purchase & project settings" },
      { href: "/admin/lookups/project-types", label: "Project types" },
      { href: "/admin/lookups/project-statuses", label: "Project statuses" },
      { href: "/admin/project-roles", label: "Project roles" },
      { href: "/admin/operations-templates", label: "Project, purchase order and contract templates", short: "Operations templates" },
      { href: "/admin/purchase-approvals", label: "Purchase approval levels" },
    ],
  },
  {
    title: "Templates",
    module: "admin.templates",
    links: [
      { href: "/admin/templates", label: "Request templates" },
      { href: "/admin/response-templates", label: "Reply and resolution templates" },
      { href: "/admin/form-rules", label: "Form rules" },
      { href: "/admin/work-templates", label: "Checklists and task templates" },
      { href: "/admin/task-layouts", label: "Task layouts" },
      { href: "/admin/checklist-items", label: "Checklist items" },
      { href: "/admin/problem-templates", label: "Problem templates" },
      { href: "/admin/lookups/service-categories", label: "Service categories" },
    ],
  },
  {
    title: "Self-service portal",
    module: "admin.portal",
    links: [
      { href: "/admin/portal-settings", label: "Portal and survey settings" },
      { href: "/admin/portal-pages", label: "Portal home pages" },
      { href: "/admin/chat-settings", label: "Live chat" },
      { href: "/admin/announcements", label: "Announcements" },
      { href: "/admin/lookups/announcement-types", label: "Announcement types" },
      { href: "/admin/lookups/announcement-templates", label: "Announcement templates" },
      { href: "/admin/solution-settings", label: "Solution configuration" },
      { href: "/admin/lookups/solution-templates", label: "Solution templates" },
      { href: "/admin/lookups/survey-questions", label: "Survey questions" },
      { href: "/admin/survey-levels", label: "Satisfaction levels" },
      { href: "/admin/survey-translations", label: "Survey translations" },
      { href: "/admin/survey-preview", label: "Survey preview" },
      { href: "/admin/survey-results", label: "Survey results" },
    ],
  },
  {
    title: "Automation",
    module: "admin.automation",
    links: [
      { href: "/automation", label: "Automation manager", wholeDesk: true },
      { href: "/admin/slas", label: "Service level agreements" },
      { href: "/admin/business-rules", label: "Business rules" },
      { href: "/admin/custom-actions", label: "Custom actions" },
      { href: "/admin/triggers", label: "Triggers" },
      { href: "/admin/custom-menu", label: "Custom menu" },
      { href: "/admin/global-variables", label: "Global variables" },
      { href: "/admin/auto-assign", label: "Technician auto-assign" },
      { href: "/admin/notifications", label: "Notification rules" },
      { href: "/admin/delegation", label: "Delegation" },
      { href: "/admin/leave", label: "Technician leave" },
      { href: "/admin/lookups/unavailability-types", label: "Unavailability types" },
    ],
  },
  {
    title: "Data",
    module: "admin.data",
    links: [
      { href: "/admin/audit-log", label: "Audit log" },
      { href: "/admin/system-log", label: "System log" },
      { href: "/admin/pii-log", label: "PII log" },
      { href: "/admin/system-status", label: "System status" },
      { href: "/admin/backups", label: "Backups" },
      { href: "/admin/retention", label: "Data retention" },
      { href: "/admin/malware-scan", label: "Malware scan" },
      { href: "/admin/evidence", label: "Evidence pack" },
      { href: "/admin/export-data", label: "Export data" },
      { href: "/admin/mailbox", label: "Mailbox" },
      { href: "/admin/mail-filter", label: "Mail filter" },
      { href: "/admin/import", label: "Import data" },
      { href: "/admin/import-history", label: "Import history" },
    ],
  },
];

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Whether a name matches the search well: every word typed starts a word of the name ("serv lev"
 * finds Service level agreements), or the search starts the name's initials ("sla", "cmdb").
 */
function strongMatch(name: string, needle: string) {
  const own = words(name);
  const typed = words(needle);
  if (typed.length && typed.every((t) => own.some((w) => w.startsWith(t)))) return true;
  const initials = own.map((w) => w[0]).join("");
  const compact = needle.replace(/[^a-z0-9]/g, "");
  return compact.length >= 2 && initials.startsWith(compact);
}

/**
 * The groups whose title or pages match the search, each keeping only the matching pages. Word
 * and initial matches win; only when there are none do matches inside a word count, so "sla"
 * finds Service level agreements rather than Survey trans·la·tions.
 */
export function searchSetup(groups: SetupGroup[], query: string): SetupGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return groups;
  const pick = (test: (name: string) => boolean) =>
    groups.map((g) => ({ ...g, links: g.links.filter((l) => test(l.label) || test(g.title)) })).filter((g) => g.links.length);
  const strong = pick((name) => strongMatch(name, needle));
  return strong.length ? strong : pick((name) => name.toLowerCase().includes(needle));
}

/**
 * The Setup page a path belongs to: the link whose path is the longest match (so a list's
 * new and edit pages count as the list). Technicians and requesters share /admin/users and
 * differ by ?type=, Technicians when it is missing.
 */
export function currentSetupLink(groups: SetupGroup[], pathname: string, type: string | null): { group: SetupGroup; link: SetupLink } | null {
  let best: { group: SetupGroup; link: SetupLink; length: number } | null = null;
  for (const group of groups) {
    for (const link of group.links) {
      const [path, query] = link.href.split("?");
      if (pathname !== path && !pathname.startsWith(`${path}/`)) continue;
      if (query) {
        const wanted = new URLSearchParams(query).get("type");
        if (wanted && wanted !== (type || "TECHNICIAN")) continue;
      }
      if (!best || path.length > best.length) best = { group, link, length: path.length };
    }
  }
  return best ? { group: best.group, link: best.link } : null;
}
