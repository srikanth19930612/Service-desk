// Admin navigation. `module` is the permission required to see the section.
export const ADMIN_SECTIONS: {
  title: string;
  module: string;
  links: { href: string; label: string }[];
}[] = [
  {
    title: "Organization",
    module: "admin.organization",
    links: [
      { href: "/admin/lookups/regions", label: "Regions" },
      { href: "/admin/sites", label: "Sites" },
      { href: "/admin/departments", label: "Departments" },
      { href: "/admin/operational-hours", label: "Operational hours" },
      { href: "/admin/holidays", label: "Holiday groups" },
    ],
  },
  {
    title: "Users & permissions",
    module: "admin.users",
    links: [
      { href: "/admin/users?type=TECHNICIAN", label: "Technicians" },
      { href: "/admin/users?type=REQUESTER", label: "Requesters" },
      { href: "/admin/roles", label: "Roles" },
      { href: "/admin/technician-groups", label: "Technician groups" },
      { href: "/admin/user-groups", label: "User groups" },
    ],
  },
  {
    title: "Helpdesk",
    module: "admin.helpdesk",
    links: [
      { href: "/admin/categories", label: "Categories" },
      { href: "/admin/lookups/statuses", label: "Statuses" },
      { href: "/admin/lookups/priorities", label: "Priorities" },
      { href: "/admin/priority-matrix", label: "Priority matrix" },
      { href: "/admin/lookups/impacts", label: "Impact" },
      { href: "/admin/lookups/urgencies", label: "Urgency" },
      { href: "/admin/lookups/levels", label: "Levels" },
      { href: "/admin/lookups/modes", label: "Modes" },
      { href: "/admin/lookups/request-types", label: "Request types" },
      { href: "/admin/lookups/closure-codes", label: "Closure codes" },
      { href: "/admin/lookups/task-types", label: "Task types" },
      { href: "/admin/lookups/worklog-types", label: "Worklog types" },
      { href: "/admin/custom-fields", label: "Additional request fields" },
      { href: "/admin/request-settings", label: "Request settings" },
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
      { href: "/admin/change-statuses", label: "Change stages and statuses" },
      { href: "/admin/change-workflows", label: "Change workflows" },
      { href: "/admin/change-templates", label: "Change templates" },
      { href: "/admin/cabs", label: "Change advisory boards" },
      { href: "/admin/change-windows", label: "Freeze and maintenance windows" },
      { href: "/admin/release-statuses", label: "Release stages and statuses" },
      { href: "/admin/lookups/release-closure-codes", label: "Release closure codes" },
    ],
  },
  {
    title: "Assets & CMDB",
    module: "admin.assets",
    links: [
      { href: "/admin/asset-settings", label: "Asset settings" },
      { href: "/admin/lookups/product-types", label: "Product types" },
      { href: "/admin/lookups/products", label: "Products" },
      { href: "/admin/lookups/vendors", label: "Vendors" },
      { href: "/admin/lookups/asset-states", label: "Asset states" },
      { href: "/admin/lookups/software", label: "Software titles" },
      { href: "/admin/lookups/ci-types", label: "CI types" },
      { href: "/admin/lookups/relationship-types", label: "Relationship types" },
      { href: "/admin/lookups/contract-types", label: "Contract types" },
      { href: "/admin/lookups/cost-centers", label: "Cost centres" },
      { href: "/admin/lookups/gl-codes", label: "GL codes" },
      { href: "/admin/operations-settings", label: "Contract, purchase and project numbers" },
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
      { href: "/admin/problem-templates", label: "Problem templates" },
      { href: "/admin/lookups/service-categories", label: "Service categories" },
    ],
  },
  {
    title: "Self-service portal",
    module: "admin.portal",
    links: [
      { href: "/admin/portal-settings", label: "Portal and survey settings" },
      { href: "/admin/announcements", label: "Announcements" },
      { href: "/admin/lookups/survey-questions", label: "Survey questions" },
      { href: "/admin/survey-results", label: "Survey results" },
    ],
  },
  {
    title: "Automation",
    module: "admin.automation",
    links: [
      { href: "/admin/slas", label: "Service level agreements" },
      { href: "/admin/business-rules", label: "Business rules" },
      { href: "/admin/auto-assign", label: "Technician auto-assign" },
      { href: "/admin/notifications", label: "Notification templates" },
      { href: "/admin/leave", label: "Technician leave" },
    ],
  },
  {
    title: "Data",
    module: "admin.data",
    links: [{ href: "/admin/audit-log", label: "Audit log" }],
  },
];
