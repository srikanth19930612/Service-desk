// Built-in reports, grouped in folders the way the reference groups its ready-made reports.
// They live in code (not the database) so they change with the app. Keys are stable: they
// appear in links (/reports/lib/<key>).
import { ReportConfigSchema, type ReportConfig } from "./config";

export type LibraryReport = { key: string; folder: string; name: string; description: string; config: ReportConfig };

type Partial_ = Partial<ReportConfig> & Pick<ReportConfig, "dataset" | "type">;
let folder = "";
const r = (key: string, name: string, description: string, config: Partial_): LibraryReport => ({ key, folder, name, description, config: ReportConfigSchema.parse(config) });
const at = (f: string) => {
  folder = f;
};

const OPEN = { state: ["IN_PROGRESS"] };
const DONE = { state: ["COMPLETED"] };
const LATE = { overdue: ["true"] };
const INC = { kind: ["INCIDENT"] };
const SR = { kind: ["SERVICE_REQUEST"] };
const done = (extra: object = {}): Partial_ => ({ dataset: "requests", type: "summary", period: "90d", dateField: "resolvedAt", filters: { ...DONE, ...extra } });

const build = (): LibraryReport[] => [
  (at("Requests"), r("created-per-month", "Requests created per month", "Incoming volume over the last year.", { dataset: "requests", type: "timeseries", interval: "month", period: "365d" })),
  r("created-per-day", "Requests created per day", "Incoming volume over the last 30 days.", { dataset: "requests", type: "timeseries", interval: "day", period: "30d" }),
  r("by-category", "Requests by category", "What people ask about (last 90 days).", { dataset: "requests", type: "summary", groupBy: "category", period: "90d" }),
  r("requests-by-department", "Requests by department", "Where requests come from (last 90 days).", { dataset: "requests", type: "summary", groupBy: "department", period: "90d" }),
  r("requests-by-mode", "Requests by mode", "Email, portal, phone and other channels (last 90 days).", { dataset: "requests", type: "summary", groupBy: "mode", period: "90d" }),
  r("requests-by-level", "Requests by level", "Support levels (last 90 days).", { dataset: "requests", type: "summary", groupBy: "level", period: "90d" }),
  r("requests-by-site", "Requests by site", "Requests per site (last 90 days).", { dataset: "requests", type: "summary", groupBy: "site", period: "90d" }),
  r("status-by-technician", "Request status by technician", "Each technician's requests by status (last 90 days).", { dataset: "requests", type: "matrix", groupBy: "technician", groupBy2: "status", period: "90d" }),
  r("status-by-category", "Request status by category", "Each category's requests by status (last 90 days).", { dataset: "requests", type: "matrix", groupBy: "category", groupBy2: "status", period: "90d" }),

  (at("Incidents"), r("incidents-by-category", "Incidents by category", "Incidents raised in the last 90 days.", { dataset: "requests", type: "summary", groupBy: "category", period: "90d", filters: INC })),
  r("incidents-by-priority", "Incidents by priority", "Incidents raised in the last 90 days.", { dataset: "requests", type: "summary", groupBy: "priority", period: "90d", filters: INC }),
  r("incidents-received-per-day", "Incidents received per day", "Last 30 days.", { dataset: "requests", type: "timeseries", interval: "day", period: "30d", filters: INC }),
  r("incidents-late-by-technician", "SLA violated incidents by technician", "Last 90 days.", { dataset: "requests", type: "summary", groupBy: "technician", period: "90d", filters: { ...INC, ...LATE } }),

  (at("Service requests"), r("service-requests-by-category", "Service requests by category", "Raised in the last 90 days.", { dataset: "requests", type: "summary", groupBy: "category", period: "90d", filters: SR })),
  r("service-requests-by-technician", "Service requests by technician", "Raised in the last 90 days.", { dataset: "requests", type: "summary", groupBy: "technician", period: "90d", filters: SR }),
  r("service-requests-received-per-day", "Service requests received per day", "Last 30 days.", { dataset: "requests", type: "timeseries", interval: "day", period: "30d", filters: SR }),

  (at("Pending requests"), r("open-by-group", "Open requests by group", "Workload per technician group right now.", { dataset: "requests", type: "summary", groupBy: "group", period: "all", filters: OPEN })),
  r("open-by-technician", "Open requests by technician", "Who holds the open work.", { dataset: "requests", type: "summary", groupBy: "technician", period: "all", filters: OPEN }),
  r("open-by-priority", "Open requests by priority", "How urgent the open work is.", { dataset: "requests", type: "summary", groupBy: "priority", period: "all", filters: OPEN }),
  r("open-by-category", "Open requests by category", "What the open work is about.", { dataset: "requests", type: "summary", groupBy: "category", period: "all", filters: OPEN }),
  r("open-by-department", "Open requests by department", "Who is waiting.", { dataset: "requests", type: "summary", groupBy: "department", period: "all", filters: OPEN }),
  r("open-list", "Open requests by due date", "Every open request, soonest due first.", { dataset: "requests", type: "tabular", period: "all", filters: OPEN, columns: ["ref", "subject", "technician", "group", "priority", "dueAt", "status"] }),

  (at("Completed requests"), r("completed-by-technician", "Completed requests by technician", "Resolved or closed in the last 90 days.", { ...done(), groupBy: "technician" })),
  r("completed-by-category", "Completed requests by category", "Resolved or closed in the last 90 days.", { ...done(), groupBy: "category" }),
  r("completed-by-group", "Completed requests by group", "Resolved or closed in the last 90 days.", { ...done(), groupBy: "group" }),
  r("completed-by-priority", "Completed requests by priority", "Resolved or closed in the last 90 days.", { ...done(), groupBy: "priority" }),
  r("completed-per-week", "Requests completed per week", "Last 90 days.", { dataset: "requests", type: "timeseries", interval: "week", period: "90d", dateField: "resolvedAt", filters: DONE }),

  (at("SLA violated requests"), r("sla-violated", "SLA violated requests", "Requests past their due time (last 30 days).", { dataset: "requests", type: "tabular", period: "30d", filters: LATE, columns: ["ref", "subject", "technician", "group", "priority", "dueAt", "status"] })),
  r("sla-by-group", "SLA results by group", "Violated and on-time requests per group (last 90 days).", { dataset: "requests", type: "matrix", groupBy: "group", groupBy2: "overdue", period: "90d" }),
  r("sla-late-by-technician", "SLA violated requests by technician", "Last 90 days.", { dataset: "requests", type: "summary", groupBy: "technician", period: "90d", filters: LATE }),
  r("sla-late-by-priority", "SLA violated requests by priority", "Last 90 days.", { dataset: "requests", type: "summary", groupBy: "priority", period: "90d", filters: LATE }),
  r("sla-late-by-category", "SLA violated requests by category", "Last 90 days.", { dataset: "requests", type: "summary", groupBy: "category", period: "90d", filters: LATE }),
  r("response-late-by-technician", "First response violated by technician", "Last 90 days.", { dataset: "requests", type: "summary", groupBy: "technician", period: "90d", filters: { responseOverdue: ["true"] } }),
  r("response-late-by-group", "First response violated by group", "Last 90 days.", { dataset: "requests", type: "summary", groupBy: "group", period: "90d", filters: { responseOverdue: ["true"] } }),

  (at("Request metrics"), r("resolution-by-technician", "Average resolution time by technician", "Clock hours from created to resolved (last 90 days).", { dataset: "requests", type: "summary", groupBy: "technician", measure: "resolutionHours", dateField: "resolvedAt", period: "90d" })),
  r("resolution-by-group", "Average resolution time by group", "Clock hours from created to resolved (last 90 days).", { dataset: "requests", type: "summary", groupBy: "group", measure: "resolutionHours", dateField: "resolvedAt", period: "90d" }),
  r("first-response-by-group", "Average first response by group", "Clock hours to the first reply (last 90 days).", { dataset: "requests", type: "summary", groupBy: "group", measure: "firstResponseHours", period: "90d" }),
  r("first-response-by-technician", "Average first response by technician", "Clock hours to the first reply (last 90 days).", { dataset: "requests", type: "summary", groupBy: "technician", measure: "firstResponseHours", period: "90d" }),
  r("fcr-by-technician", "First-call resolution by technician", "Resolved first time against not (completed in the last 90 days).", { ...done(), type: "matrix", groupBy: "technician", groupBy2: "fcr" }),
  r("fcr-by-group", "First-call resolution by group", "Resolved first time against not (completed in the last 90 days).", { ...done(), type: "matrix", groupBy: "group", groupBy2: "fcr" }),
  r("reopened-by-technician", "Requests reopened by technician", "Times reopened (last 90 days).", { dataset: "requests", type: "summary", groupBy: "technician", measure: "reopenCount", period: "90d" }),
  r("reopened-by-group", "Requests reopened by group", "Times reopened (last 90 days).", { dataset: "requests", type: "summary", groupBy: "group", measure: "reopenCount", period: "90d" }),
  r("on-hold-by-technician", "Requests put on hold by technician", "Times put on hold (last 90 days).", { dataset: "requests", type: "summary", groupBy: "technician", measure: "onHoldCount", period: "90d" }),
  r("on-hold-hours-by-group", "Hours on hold by group", "Time spent on hold (last 90 days).", { dataset: "requests", type: "summary", groupBy: "group", measure: "onHoldHours", period: "90d" }),
  r("reassigned-by-group", "Technician reassignments by group", "How often requests changed hands (last 90 days).", { dataset: "requests", type: "summary", groupBy: "group", measure: "technicianReassignCount", period: "90d" }),
  r("group-reassigned-by-category", "Group reassignments by category", "How often requests moved between groups (last 90 days).", { dataset: "requests", type: "summary", groupBy: "category", measure: "groupReassignCount", period: "90d" }),
  r("updates-by-technician", "Request updates by technician", "Number of changes made (last 90 days).", { dataset: "requests", type: "summary", groupBy: "technician", measure: "updateCount", period: "90d" }),
  r("reopened-list", "Reopened requests", "Requests reopened at least once (last 90 days).", { dataset: "requests", type: "tabular", period: "90d", filters: { reopened: ["true"] }, columns: ["ref", "subject", "technician", "reopenCount", "reassignCount", "status"] }),

  (at("Time spent"), r("time-by-technician", "Time spent by technician", "Hours logged on requests (last 30 days).", { dataset: "worklogs", type: "summary", groupBy: "technician", measure: "hours", period: "30d" })),
  r("time-by-type", "Time spent by worklog type", "Hours logged on requests (last 30 days).", { dataset: "worklogs", type: "summary", groupBy: "type", measure: "hours", period: "30d" }),
  r("time-by-category", "Time spent by request category", "Hours logged on requests (last 90 days).", { dataset: "worklogs", type: "summary", groupBy: "category", measure: "hours", period: "90d" }),
  r("time-list", "Time entries", "Every time entry on requests (last 30 days).", { dataset: "worklogs", type: "tabular", period: "30d" }),
  r("cost-by-technician", "Cost of time by technician", "Labour and other charges on requests (last 90 days).", { dataset: "worklogs", type: "summary", groupBy: "technician", measure: "cost", period: "90d" }),
  r("cost-by-category", "Cost of time by request category", "Labour and other charges on requests (last 90 days).", { dataset: "worklogs", type: "summary", groupBy: "category", measure: "cost", period: "90d" }),

  (at("Archived requests"), r("archived-by-category", "Archived requests by category", "Requests moved to the archive.", { dataset: "requests", type: "summary", groupBy: "category", period: "all", filters: { archived: ["true"] } })),
  r("archived-by-technician", "Archived requests by technician", "Requests moved to the archive.", { dataset: "requests", type: "summary", groupBy: "technician", period: "all", filters: { archived: ["true"] } }),
  r("archived-list", "Archived requests", "Every archived request.", { dataset: "requests", type: "tabular", period: "all", filters: { archived: ["true"] }, columns: ["ref", "subject", "technician", "status", "createdAt", "archived"] }),

  (at("Survey"), r("survey-by-technician", "Satisfaction by technician", "Average survey score (last 90 days).", { dataset: "surveys", type: "summary", groupBy: "technician", measure: "score", period: "90d" })),
  r("survey-by-group", "Satisfaction by group", "Average survey score (last 90 days).", { dataset: "surveys", type: "summary", groupBy: "group", measure: "score", period: "90d" }),
  r("survey-responses", "Survey responses", "Every answered survey (last 90 days).", { dataset: "surveys", type: "tabular", period: "90d" }),

  (at("Problems"), r("problems-by-status", "Problems by status", "Open, pending and closed problems.", { dataset: "problems", type: "summary", groupBy: "status", period: "all" })),
  r("problems-by-category", "Problems by category", "All problems.", { dataset: "problems", type: "summary", groupBy: "category", period: "all" }),
  r("problems-by-priority", "Problems by priority", "All problems.", { dataset: "problems", type: "summary", groupBy: "priority", period: "all" }),
  r("problems-pending-by-technician", "Pending problems by technician", "Problems still being worked on.", { dataset: "problems", type: "summary", groupBy: "technician", period: "all", filters: { state: ["open"] } }),
  r("problems-completed-by-category", "Completed problems by category", "Resolved, closed or cancelled.", { dataset: "problems", type: "summary", groupBy: "category", period: "all", filters: { state: ["done"] } }),
  r("problems-known-errors", "Known errors", "Problems with a workaround published as a known error.", { dataset: "problems", type: "summary", groupBy: "knownError", period: "all" }),

  (at("Changes"), r("changes-by-type-stage", "Changes by type and stage", "Where changes are in their life cycle.", { dataset: "changes", type: "matrix", groupBy: "changeType", groupBy2: "stage", period: "365d" })),
  r("changes-upcoming", "Changes scheduled", "Open changes with a schedule, newest first.", { dataset: "changes", type: "tabular", period: "all", dateField: "scheduledStart", filters: { open: ["open"] } }),
  r("changes-by-risk", "Changes by risk", "Changes raised in the last year.", { dataset: "changes", type: "summary", groupBy: "risk", period: "365d" }),
  r("changes-by-owner", "Changes by owner", "Changes raised in the last year.", { dataset: "changes", type: "summary", groupBy: "owner", period: "365d" }),
  r("changes-pending-by-type", "Pending changes by type", "Changes not yet closed.", { dataset: "changes", type: "summary", groupBy: "changeType", period: "all", filters: { open: ["open"] } }),
  r("changes-by-cab", "Changes by CAB outcome", "Changes raised in the last year.", { dataset: "changes", type: "summary", groupBy: "cab", period: "365d" }),

  (at("Releases"), r("releases-by-stage", "Releases by stage", "Where releases are.", { dataset: "releases", type: "summary", groupBy: "stage", period: "all" })),
  r("releases-pending-by-stage", "Pending releases by stage", "Releases not yet completed.", { dataset: "releases", type: "summary", groupBy: "stage", period: "all", filters: { open: ["open"] } }),
  r("releases-completed-by-manager", "Completed releases by manager", "Releases completed in the last year.", { dataset: "releases", type: "summary", groupBy: "manager", period: "365d", dateField: "completedAt", filters: { open: ["done"] } }),
  r("releases-by-status", "Releases by status", "All releases.", { dataset: "releases", type: "summary", groupBy: "status", period: "all" }),

  (at("Assets"), r("assets-by-state", "Assets by state", "In store, in use, in repair and more.", { dataset: "assets", type: "summary", groupBy: "state", period: "all" })),
  r("assets-by-type", "Assets by product type", "What kinds of things you own.", { dataset: "assets", type: "summary", groupBy: "productType", period: "all" }),
  r("assets-by-site", "Assets by site", "Where your assets are.", { dataset: "assets", type: "summary", groupBy: "site", period: "all" }),
  r("assets-by-vendor", "Assets by vendor", "Who supplied them.", { dataset: "assets", type: "summary", groupBy: "vendor", period: "all" }),
  r("assets-by-department", "Assets by department", "Who uses them.", { dataset: "assets", type: "summary", groupBy: "department", period: "all" }),
  r("asset-cost-by-site", "Asset purchase cost by site", "Total purchase cost recorded per site.", { dataset: "assets", type: "summary", groupBy: "site", measure: "purchaseCost", period: "all" }),
  r("assets-warranty-ending", "Warranties ending", "Assets by warranty end date.", { dataset: "assets", type: "tabular", period: "all", dateField: "warrantyExpiry" }),

  (at("Asset loans"), r("loans-by-state", "Loans by state", "On loan, overdue and returned.", { dataset: "loans", type: "summary", groupBy: "state", period: "all" })),
  r("loans-out", "Assets currently on loan", "Every asset out on loan, including overdue ones.", { dataset: "loans", type: "tabular", period: "all", filters: { state: ["out"] } }),
  r("loans-overdue", "Overdue loans", "Assets that should have come back.", { dataset: "loans", type: "tabular", period: "all", filters: { state: ["overdue"] } }),
  r("loans-by-borrower", "Loans by borrower", "Loans made in the last year.", { dataset: "loans", type: "summary", groupBy: "user", period: "365d" }),
  r("loan-history", "Loan history", "Every loan in the last year.", { dataset: "loans", type: "tabular", period: "365d" }),

  // Phase 424: by customer and by the service contracts held with them.
  (at("Customers and service contracts"), r("requests-by-customer", "Requests by customer", "Who raised how much (last 90 days).", { dataset: "requests", type: "summary", groupBy: "customer", period: "90d" })),
  r("requests-by-customer-last-month", "Requests by customer, last month", "The calendar month just ended.", { dataset: "requests", type: "summary", groupBy: "customer", period: "lastMonth" }),
  r("open-requests-by-customer", "Open requests by customer", "Everything still open, whenever it was raised.", { dataset: "requests", type: "summary", groupBy: "customer", period: "all", filters: OPEN }),
  r("status-by-customer", "Request status by customer", "Each customer's requests by status (last 90 days).", { dataset: "requests", type: "matrix", groupBy: "customer", groupBy2: "status", period: "90d" }),
  r("sla-by-customer", "SLA by customer", "Completed in the last 90 days: within the SLA or violated.", { ...done(), type: "matrix", groupBy: "customer", groupBy2: "overdue" }),
  r("resolution-time-by-customer", "Resolution time by customer", "Average clock hours from created to resolved (last 90 days).", { ...done(), groupBy: "customer", measure: "resolutionHours" }),
  r("requests-by-service-contract", "Requests by service contract", "Requests under each contract (last 90 days).", { dataset: "requests", type: "summary", groupBy: "serviceContract", period: "90d" }),
  r("sla-by-service-contract", "SLA by service contract", "Completed in the last 90 days: within the SLA or violated.", { ...done(), type: "matrix", groupBy: "serviceContract", groupBy2: "overdue" }),
  r("time-by-customer", "Time spent by customer", "Hours logged on each customer's requests (last 90 days).", { dataset: "worklogs", type: "summary", groupBy: "customer", measure: "hours", period: "90d" }),
  r("time-by-customer-last-month", "Time spent by customer, last month", "Hours logged in the calendar month just ended.", { dataset: "worklogs", type: "summary", groupBy: "customer", measure: "hours", period: "lastMonth" }),
  r("service-contracts-all", "Service contracts", "Every contract with its term, value, status and visits.", { dataset: "serviceContracts", type: "tabular", dateField: "endDate", period: "all" }),
  r("service-contracts-ending", "Service contracts ending within 90 days", "Renew them, or let them end on purpose.", { dataset: "serviceContracts", type: "tabular", dateField: "endDate", period: "all", filters: { ending: ["90"] } }),
  r("service-contract-value-by-customer", "Contract value by customer", "The value of the contracts held with each customer.", { dataset: "serviceContracts", type: "summary", groupBy: "customer", measure: "value", dateField: "endDate", period: "all" }),
  r("service-contracts-by-kind", "Service contracts by kind", "AMC, CMC, O&M and the rest.", { dataset: "serviceContracts", type: "summary", groupBy: "kind", dateField: "endDate", period: "all" }),
  r("visits-missed", "Visits missed", "Planned visits whose day has gone without the visit being done.", { dataset: "serviceVisits", type: "tabular", dateField: "plannedFor", period: "all", filters: { state: ["missed"] } }),
  r("visits-by-customer", "Visits by customer", "Done, missed, due and planned, per customer.", { dataset: "serviceVisits", type: "matrix", groupBy: "customer", groupBy2: "state", dateField: "plannedFor", period: "all" }),

  (at("Contracts"), r("contracts-by-end", "Contracts by end date", "Every contract, latest end date first.", { dataset: "contracts", type: "tabular", dateField: "endDate", period: "all", columns: ["ref", "name", "vendor", "endDate", "value"] })),
  r("contract-value-by-vendor", "Contract value by vendor", "What you pay each supplier under contract.", { dataset: "contracts", type: "summary", groupBy: "vendor", measure: "value", period: "all" }),
  r("contracts-by-type", "Contracts by type", "All contracts.", { dataset: "contracts", type: "summary", groupBy: "type", period: "all" }),
  r("contracts-by-owner", "Contracts by owner", "All contracts.", { dataset: "contracts", type: "summary", groupBy: "owner", period: "all" }),

  (at("Purchase"), r("purchases-by-status", "Purchase orders by status", "Where orders are stuck.", { dataset: "purchases", type: "summary", groupBy: "status", period: "365d" })),
  r("spend-by-cost-centre", "Spend by cost centre", "Ordered value per cost centre (last 12 months).", { dataset: "purchases", type: "summary", groupBy: "costCenter", measure: "total", period: "365d" }),
  r("purchases-by-vendor", "Purchase orders by vendor", "Orders in the last 12 months.", { dataset: "purchases", type: "summary", groupBy: "vendor", measure: "total", period: "365d" }),
  r("purchases-by-requester", "Purchase orders by requester", "Orders in the last 12 months.", { dataset: "purchases", type: "summary", groupBy: "requester", period: "365d" }),
  r("purchases-per-month", "Purchase orders per month", "Orders raised in the last 12 months.", { dataset: "purchases", type: "timeseries", interval: "month", period: "365d" }),

  (at("Projects"), r("projects-by-status", "Projects by status", "All projects.", { dataset: "projects", type: "summary", groupBy: "status", period: "all" })),
  r("projects-by-type", "Projects by project type", "All projects.", { dataset: "projects", type: "summary", groupBy: "type", period: "all" }),
  r("projects-estimated-vs-actual", "Estimated against actual hours", "Open and closed projects with their hours.", { dataset: "projects", type: "tabular", period: "all" }),
  r("projects-over-hours", "Projects over their estimate", "Logged hours against the estimate.", { dataset: "projects", type: "summary", groupBy: "hoursOver", period: "all" }),
  r("projects-cost-by-type", "Project cost by type", "Cost of the time logged on projects.", { dataset: "projects", type: "summary", groupBy: "type", measure: "actualCost", period: "all" }),
  r("projects-overdue", "Overdue projects", "Open projects past their end date.", { dataset: "projects", type: "summary", groupBy: "overdue", period: "all", filters: { open: ["open"] } }),
  r("projects-by-manager", "Projects by manager", "Who runs what.", { dataset: "projects", type: "summary", groupBy: "owner", period: "all" }),
  r("projects-due-this-month", "Projects ending in the next 30 days", "By end date.", { dataset: "projects", type: "tabular", period: "30d", dateField: "endDate", filters: { open: ["open"] } }),

  (at("Solutions"), r("solutions-by-views", "Most viewed solutions by topic", "Total views per topic.", { dataset: "solutions", type: "summary", groupBy: "topic", measure: "views", period: "all" })),
  r("solutions-by-status", "Solutions by status", "Drafts, waiting for approval and published.", { dataset: "solutions", type: "summary", groupBy: "status", period: "all" }),
  r("solutions-by-author", "Solutions by author", "Who writes the knowledge base.", { dataset: "solutions", type: "summary", groupBy: "author", period: "all" }),
];

export const LIBRARY: LibraryReport[] = build();
export const LIBRARY_FOLDERS = [...new Set(LIBRARY.map((l) => l.folder))];

export const libraryReport = (key: string) => LIBRARY.find((l) => l.key === key) ?? null;
