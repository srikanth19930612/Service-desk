// The request list's own columns, in their order (Phase 231: apart from list-columns.ts, which reads
// the list's query, so the browser's row colours can name them too). Pure.

export const LIST_COLUMNS = [
  { key: "requester", label: "Requester", default: true },
  { key: "technician", label: "Technician", default: true },
  { key: "group", label: "Group", default: true },
  { key: "status", label: "Status", default: true },
  { key: "priority", label: "Priority", default: false },
  { key: "dueBy", label: "Due by", default: true },
  { key: "created", label: "Created", default: true },
  { key: "category", label: "Category", default: false },
  { key: "site", label: "Site", default: false },
  { key: "lastActivity", label: "Last activity", default: false },
  // Phase 229: the reference's other columns that have something behind them here (list-cells.ts).
  { key: "responseDue", label: "Response due date", default: false },
  { key: "responded", label: "Responded time", default: false },
  { key: "resolved", label: "Resolved time", default: false },
  { key: "completed", label: "Completed time", default: false },
  { key: "createdBy", label: "Created by", default: false },
  { key: "department", label: "Department", default: false },
  // Phase 421: the customer company the request is for.
  { key: "customer", label: "Customer", default: false },
  // Phase 423: the service contract the request falls under.
  { key: "serviceContract", label: "Service contract", default: false },
  { key: "requestType", label: "Request type", default: false },
  { key: "mode", label: "Mode", default: false },
  { key: "level", label: "Level", default: false },
  { key: "impact", label: "Impact", default: false },
  { key: "urgency", label: "Urgency", default: false },
  { key: "subCategory", label: "Sub category", default: false },
  { key: "item", label: "Item", default: false },
  { key: "serviceCategory", label: "Service category", default: false },
  { key: "template", label: "Template", default: false },
  { key: "sla", label: "SLA", default: false },
  { key: "approvalStatus", label: "Approval status", default: false },
  { key: "editor", label: "Editor", default: false },
  { key: "lastUpdatedBy", label: "Last updated by", default: false },
  { key: "maintenance", label: "Maintenance", default: false },
  { key: "project", label: "Project ID", default: false },
  { key: "totalCost", label: "Total cost", default: false },
  { key: "linkedTo", label: "Linked requests", default: false },
  // Phase 230: the tasks done and who is working on the request (worklog-timer.ts).
  { key: "tasks", label: "Tasks", default: false },
  { key: "worklogTimer", label: "Worklog timer", default: false },
] as const;
