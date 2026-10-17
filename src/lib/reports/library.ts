// Built-in reports. They live in code (not the database) so they change with the app.
import { ReportConfigSchema, type ReportConfig } from "./config";

export type LibraryReport = { key: string; name: string; description: string; config: ReportConfig };

const r = (key: string, name: string, description: string, config: Partial<ReportConfig> & Pick<ReportConfig, "dataset" | "type">): LibraryReport => ({
  key,
  name,
  description,
  config: ReportConfigSchema.parse(config),
});

export const LIBRARY: LibraryReport[] = [
  r("open-by-group", "Open requests by group", "Workload per technician group right now.", { dataset: "requests", type: "summary", groupBy: "group", period: "all", filters: { state: ["IN_PROGRESS"] } }),
  r("open-by-technician", "Open requests by technician", "Who holds the open work.", { dataset: "requests", type: "summary", groupBy: "technician", period: "all", filters: { state: ["IN_PROGRESS"] } }),
  r("open-by-priority", "Open requests by priority", "How urgent the open work is.", { dataset: "requests", type: "summary", groupBy: "priority", period: "all", filters: { state: ["IN_PROGRESS"] } }),
  r("created-per-month", "Requests created per month", "Incoming volume over the last year.", { dataset: "requests", type: "timeseries", interval: "month", period: "365d" }),
  r("created-per-day", "Requests created per day", "Incoming volume over the last 30 days.", { dataset: "requests", type: "timeseries", interval: "day", period: "30d" }),
  r("by-category", "Requests by category", "What people ask about (last 90 days).", { dataset: "requests", type: "summary", groupBy: "category", period: "90d" }),
  r("sla-violated", "SLA violated requests", "Requests past their due time (last 30 days).", { dataset: "requests", type: "tabular", period: "30d", filters: { overdue: ["true"] }, columns: ["ref", "subject", "technician", "group", "priority", "dueAt", "status"] }),
  r("sla-by-group", "SLA results by group", "Violated and on-time requests per group (last 90 days).", { dataset: "requests", type: "matrix", groupBy: "group", groupBy2: "overdue", period: "90d" }),
  r("resolution-by-technician", "Average resolution time by technician", "Clock hours from created to resolved (last 90 days).", { dataset: "requests", type: "summary", groupBy: "technician", measure: "resolutionHours", dateField: "resolvedAt", period: "90d" }),
  r("first-response-by-group", "Average first response by group", "Clock hours to the first reply (last 90 days).", { dataset: "requests", type: "summary", groupBy: "group", measure: "firstResponseHours", period: "90d" }),
  r("survey-by-technician", "Satisfaction by technician", "Average survey score (last 90 days).", { dataset: "surveys", type: "summary", groupBy: "technician", measure: "score", period: "90d" }),
  r("problems-by-status", "Problems by status", "Open, pending and closed problems.", { dataset: "problems", type: "summary", groupBy: "status", period: "all" }),
  r("changes-by-type-stage", "Changes by type and stage", "Where changes are in their life cycle.", { dataset: "changes", type: "matrix", groupBy: "changeType", groupBy2: "stage", period: "365d" }),
  r("changes-upcoming", "Changes scheduled", "Open changes with a schedule, newest first.", { dataset: "changes", type: "tabular", period: "all", dateField: "scheduledStart", filters: { open: ["open"] } }),
  r("assets-by-state", "Assets by state", "In store, in use, in repair and more.", { dataset: "assets", type: "summary", groupBy: "state", period: "all" }),
  r("assets-by-type", "Assets by product type", "What kinds of things you own.", { dataset: "assets", type: "summary", groupBy: "productType", period: "all" }),
  r("asset-cost-by-site", "Asset purchase cost by site", "Total purchase cost recorded per site.", { dataset: "assets", type: "summary", groupBy: "site", measure: "purchaseCost", period: "all" }),
  r("contracts-by-end", "Contracts by end date", "Every contract, latest end date first.", { dataset: "contracts", type: "tabular", dateField: "endDate", period: "all", columns: ["ref", "name", "vendor", "endDate", "value"] }),
  r("contract-value-by-vendor", "Contract value by vendor", "What you pay each supplier under contract.", { dataset: "contracts", type: "summary", groupBy: "vendor", measure: "value", period: "all" }),
  r("purchases-by-status", "Purchase orders by status", "Where orders are stuck.", { dataset: "purchases", type: "summary", groupBy: "status", period: "365d" }),
  r("spend-by-cost-centre", "Spend by cost centre", "Ordered value per cost centre (last 12 months).", { dataset: "purchases", type: "summary", groupBy: "costCenter", measure: "total", period: "365d" }),
  r("solutions-by-views", "Most viewed solutions by topic", "Total views per topic.", { dataset: "solutions", type: "summary", groupBy: "topic", measure: "views", period: "all" }),
];

export const libraryReport = (key: string) => LIBRARY.find((l) => l.key === key) ?? null;
