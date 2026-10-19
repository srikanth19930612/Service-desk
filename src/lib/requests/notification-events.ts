// Notification events and their default email templates.
// Placeholders use {{name}}; see PLACEHOLDERS for what each event can use.

export const PLACEHOLDERS: Record<string, string> = {
  "request.ref": "Request reference, e.g. INC-42",
  "request.subject": "Subject",
  "request.description": "Description",
  "request.status": "Current status",
  "request.priority": "Priority",
  "request.dueBy": "Resolution due date",
  "request.link": "Link to the request (technician console)",
  "request.portalLink": "Link to the request in the self-service portal",
  "survey.link": "Link to the satisfaction survey (survey email only)",
  "approvals.link": "Link to the approver's pending approvals page",
  "request.resolution": "Resolution text",
  "requester.name": "Requester name",
  "technician.name": "Assigned technician",
  "group.name": "Assigned group",
  "actor.name": "Person who made the change",
  "comment.body": "Reply, note or message text",
  "escalation.level": "Escalation level",
  "approval.comment": "Approver comment",
  "approval.decision": "Approved or rejected",
};

export const NOTIFICATION_MODULES = {
  request: "Requests",
  problem: "Problems",
  change: "Changes",
  release: "Releases",
  purchase: "Purchase orders",
  contract: "Contracts",
  asset: "Assets",
  project: "Projects",
  solution: "Solutions",
  cmdb: "CMDB",
  task: "Tasks",
} as const;
export type NotificationModule = keyof typeof NOTIFICATION_MODULES;

/** Placeholders the other modules' events can use (requests use PLACEHOLDERS). */
export const MODULE_PLACEHOLDERS: Record<Exclude<NotificationModule, "request">, Record<string, string>> = {
  problem: { "problem.ref": "Problem reference", "problem.title": "Title", "problem.link": "Link to the problem", "technician.name": "Assigned technician", "actor.name": "Person who made the change" },
  change: { "change.ref": "Change reference", "change.title": "Title", "change.status": "New status", "change.roles": "Roles given", "change.comment": "Comment", "actor.name": "Person who made the change" },
  release: { "release.ref": "Release reference", "release.title": "Title", "release.status": "New status", "release.comment": "Comment", "actor.name": "Person who made the change" },
  purchase: { "purchase.ref": "Order reference", "purchase.title": "Title", "purchase.step": "Approval step", "purchase.total": "Order total", "purchase.decision": "approved or rejected", "purchase.comment": "Comment", "actor.name": "Person who made the change" },
  contract: { "contract.ref": "Contract reference", "contract.name": "Name", "contract.vendor": "Vendor", "contract.days": "Days until it ends", "contract.endDate": "End date" },
  asset: { "asset.list": "The assets, one per line", "user.name": "Person the assets went to", "asset.days": "Days ahead the reminder looks", "asset.lines": "Warranties and licences ending, one per line" },
  project: { "project.ref": "Project reference", "project.title": "Title", "project.status": "New status", "project.role": "Role given", "task.title": "Task", "user.name": "Person told", "actor.name": "Person who made the change" },
  solution: { "solution.ref": "Solution reference", "solution.title": "Title", "solution.decision": "approved and published, or sent back", "solution.outcome": "Changes approved, Changes need more work, Solution approved or Solution needs changes", "solution.comment": "Reviewer comment", "solution.kind": "a new solution, or proposed changes", "author.name": "Author", "actor.name": "Person who made the change" },
  cmdb: { "ci.name": "CI name", "ci.type": "CI type", "ci.changes": "What changed, one per line", "actor.name": "Person who made the change" },
  task: { "task.title": "Task", "task.parent": "The record the task belongs to", "task.dueBy": "Due date", "user.name": "Task owner", "actor.name": "Person who made the change" },
};

export type NotificationEvent = {
  event: string;
  label: string;
  audience: string;
  subject: string;
  body: string;
  /** Which module's page lists it; requests when left out. */
  module?: NotificationModule;
};

export const NOTIFICATION_EVENTS: NotificationEvent[] = [
  {
    event: "request.created.requester",
    label: "Request received",
    audience: "Requester",
    subject: "[{{request.ref}}] We received your request: {{request.subject}}",
    body: "Hello {{requester.name}},\n\nThanks for contacting the service desk. Your request {{request.ref}} has been logged and our team will look at it shortly.\n\nSubject: {{request.subject}}\n\nYou can reply to this email to add more information.\n\n{{request.portalLink}}",
  },
  {
    event: "request.created.group",
    label: "New request for a group",
    audience: "Group members",
    subject: "[{{request.ref}}] New request in {{group.name}}: {{request.subject}}",
    body: "A new request is waiting in {{group.name}}.\n\nRequester: {{requester.name}}\nPriority: {{request.priority}}\nDue by: {{request.dueBy}}\n\n{{request.description}}\n\n{{request.link}}",
  },
  {
    event: "request.assigned.technician",
    label: "Request assigned",
    audience: "Assigned technician",
    subject: "[{{request.ref}}] Assigned to you: {{request.subject}}",
    body: "Hello {{technician.name}},\n\n{{request.ref}} has been assigned to you by {{actor.name}}.\n\nRequester: {{requester.name}}\nPriority: {{request.priority}}\nDue by: {{request.dueBy}}\n\n{{request.description}}\n\n{{request.link}}",
  },
  {
    event: "request.reply.requester",
    label: "Technician reply",
    audience: "Requester (and CC)",
    subject: "Re: [{{request.ref}}] {{request.subject}}",
    body: "{{comment.body}}\n\n--\n{{actor.name}}, Service Desk\nReference: {{request.ref}}",
  },
  {
    event: "request.requester_message.technician",
    label: "Requester replied",
    audience: "Assigned technician",
    subject: "[{{request.ref}}] {{requester.name}} replied: {{request.subject}}",
    body: "{{requester.name}} added a message to {{request.ref}}:\n\n{{comment.body}}\n\n{{request.link}}",
  },
  {
    event: "request.note.technician",
    label: "Note added",
    audience: "Assigned technician",
    subject: "[{{request.ref}}] New note from {{actor.name}}",
    body: "{{actor.name}} added a note to {{request.ref}} ({{request.subject}}):\n\n{{comment.body}}\n\n{{request.link}}",
  },
  {
    event: "request.status.requester",
    label: "Status changed",
    audience: "Requester",
    subject: "[{{request.ref}}] Status is now {{request.status}}",
    body: "Hello {{requester.name}},\n\nThe status of your request {{request.ref}} ({{request.subject}}) changed to {{request.status}}.\n\n{{request.portalLink}}",
  },
  {
    event: "request.resolved.requester",
    label: "Request resolved",
    audience: "Requester",
    subject: "[{{request.ref}}] Resolved: {{request.subject}}",
    body: "Hello {{requester.name}},\n\nWe have resolved your request {{request.ref}}.\n\nResolution:\n{{request.resolution}}\n\nIf the problem is not fixed, just reply to this email and we will reopen it.",
  },
  {
    event: "request.closed.requester",
    label: "Request closed",
    audience: "Requester",
    subject: "[{{request.ref}}] Closed: {{request.subject}}",
    body: "Hello {{requester.name}},\n\nYour request {{request.ref}} is now closed. Thank you for contacting the service desk.",
  },
  {
    event: "survey.requester",
    label: "Satisfaction survey",
    audience: "Requester",
    subject: "[{{request.ref}}] How did we do?",
    body: "Hello {{requester.name}},\n\nYour request {{request.ref}} ({{request.subject}}) is complete. We would value a minute of your time to tell us how it went:\n\n{{survey.link}}\n\nThank you.",
  },
  {
    event: "sla.response.escalation",
    label: "Response SLA escalation",
    audience: "Escalation recipients",
    subject: "[{{request.ref}}] First response overdue: {{request.subject}}",
    body: "{{request.ref}} has not had a first response within its SLA.\n\nTechnician: {{technician.name}}\nGroup: {{group.name}}\nPriority: {{request.priority}}\n\n{{request.link}}",
  },
  {
    event: "sla.resolution.escalation",
    label: "Resolution SLA escalation",
    audience: "Escalation recipients",
    subject: "[{{request.ref}}] Escalation level {{escalation.level}}: {{request.subject}}",
    body: "{{request.ref}} is at escalation level {{escalation.level}}.\n\nDue by: {{request.dueBy}}\nTechnician: {{technician.name}}\nGroup: {{group.name}}\nPriority: {{request.priority}}\n\n{{request.link}}",
  },
  {
    event: "approval.requested.approver",
    label: "Approval requested",
    audience: "Approver",
    subject: "[{{request.ref}}] Your approval is needed: {{request.subject}}",
    body: "Hello,\n\n{{actor.name}} asked for your approval on {{request.ref}} ({{request.subject}}) raised by {{requester.name}}.\n\n{{request.description}}\n\nApprove or reject it here:\n{{approvals.link}}",
  },
  {
    event: "approval.decided.technician",
    label: "Approval decided",
    audience: "Assigned technician",
    subject: "[{{request.ref}}] Approval {{approval.decision}}",
    body: "{{actor.name}} {{approval.decision}} {{request.ref}} ({{request.subject}}).\n\nComment: {{approval.comment}}\n\n{{request.link}}",
  },
  {
    event: "request.cancelled.requester",
    label: "Request cancelled",
    audience: "Requester",
    subject: "[{{request.ref}}] Cancelled: {{request.subject}}",
    body: "Hello {{requester.name}},\n\nYour request {{request.ref}} ({{request.subject}}) has been cancelled by {{actor.name}}.\n\nIf this is a mistake, reply to this email and we will look at it again.\n\n{{request.portalLink}}",
  },
  {
    event: "request.edited_by_requester.technician",
    label: "Requester edited the request",
    audience: "Assigned technician",
    subject: "[{{request.ref}}] {{requester.name}} edited the request: {{request.subject}}",
    body: "{{requester.name}} changed the subject or description of {{request.ref}}.\n\nSubject: {{request.subject}}\n\n{{request.description}}\n\n{{request.link}}",
  },
  {
    event: "request.reopened_by_requester.technician",
    label: "Requester reopened the request",
    audience: "Assigned technician",
    subject: "[{{request.ref}}] Reopened by {{requester.name}}: {{request.subject}}",
    body: "{{requester.name}} replied to the completed request {{request.ref}}, so it is open again:\n\n{{comment.body}}\n\n{{request.link}}",
  },
  {
    event: "request.follower.added.user",
    label: "Added as a follower",
    audience: "The new follower",
    subject: "[{{request.ref}}] You now follow: {{request.subject}}",
    body: "{{actor.name}} added you as a follower of {{request.ref}} ({{request.subject}}). You will get its technician notifications.\n\n{{request.link}}",
  },
  {
    event: "request.shared.user",
    label: "Request shared",
    audience: "The person it was shared with",
    subject: "[{{request.ref}}] Shared with you: {{request.subject}}",
    body: "Hello {{user.name}},\n\n{{actor.name}} shared request {{request.ref}} with you: {{request.subject}}.\n\nYou can read it and follow its progress.\n\n{{request.link}}",
  },
  // ---- other modules (sent through src/lib/notify-event.ts)
  {
    module: "project",
    event: "project.member.added",
    label: "Added to a project",
    audience: "The person added",
    subject: "[{{project.ref}}] You are on the project: {{project.title}}",
    body: "Hello {{user.name}},\n\n{{actor.name}} added you to project {{project.ref}} {{project.title}} as {{project.role}}.",
  },
  {
    module: "project",
    event: "project.status.members",
    label: "Project status changed",
    audience: "Members and stakeholders",
    subject: "[{{project.ref}}] {{project.title}} is now {{project.status}}",
    body: "{{actor.name}} set project {{project.ref}} {{project.title}} to {{project.status}}.",
  },
  {
    module: "project",
    event: "project.task.assigned",
    label: "Project task assigned",
    audience: "Task owner",
    subject: "[{{project.ref}}] Task for you: {{task.title}}",
    body: "Hello {{user.name}},\n\n{{actor.name}} gave you the task \"{{task.title}}\" on project {{project.ref}} {{project.title}}.",
  },
  {
    module: "solution",
    event: "solution.pending.approvers",
    label: "Solution waiting for approval",
    audience: "Solution approvers",
    subject: "[{{solution.ref}}] Solution waiting for approval: {{solution.title}}",
    body: "{{author.name}} submitted {{solution.kind}} for approval: {{solution.ref}} \"{{solution.title}}\".",
  },
  {
    module: "solution",
    event: "solution.decided.author",
    label: "Solution approved or sent back",
    audience: "Author",
    subject: "[{{solution.ref}}] {{solution.outcome}}",
    body: "Hello {{author.name}},\n\nYour solution {{solution.ref}} \"{{solution.title}}\" was {{solution.decision}} by {{actor.name}}.\n\n{{solution.comment}}",
  },
  {
    module: "cmdb",
    event: "ci.updated.owner",
    label: "CI changed",
    audience: "CI owner",
    subject: "CI {{ci.name}} was changed",
    body: "{{actor.name}} changed the {{ci.type}} {{ci.name}}:\n\n{{ci.changes}}",
  },
  {
    module: "task",
    event: "task.assigned.owner",
    label: "Task assigned",
    audience: "Task owner",
    subject: "Task for you: {{task.title}} ({{task.parent}})",
    body: "Hello {{user.name}},\n\n{{actor.name}} gave you the task \"{{task.title}}\" on {{task.parent}}.\nDue by: {{task.dueBy}}",
  },
  {
    module: "problem",
    event: "problem.assigned.technician",
    label: "Problem assigned",
    audience: "Assigned technician",
    subject: "[{{problem.ref}}] Problem assigned to you: {{problem.title}}",
    body: "Hello {{technician.name}},\n\n{{actor.name}} assigned problem {{problem.ref}} to you: {{problem.title}}.",
  },
  {
    module: "change",
    event: "change.status.roles",
    label: "Change entered a status",
    audience: "The roles the status notifies",
    subject: "[{{change.ref}}] Change status: {{change.status}}: {{change.title}}",
    body: "{{actor.name}} moved the change to \"{{change.status}}\".\n\n{{change.comment}}",
  },
  {
    module: "change",
    event: "change.role.assigned",
    label: "Change role given",
    audience: "The people given a role",
    subject: "[{{change.ref}}] You have a role on a change: {{change.title}}",
    body: "{{actor.name}} gave you a role on this change: {{change.roles}}.",
  },
  {
    module: "release",
    event: "release.status.roles",
    label: "Release entered a status",
    audience: "The roles the status notifies",
    subject: "[{{release.ref}}] Release status: {{release.status}}: {{release.title}}",
    body: "{{actor.name}} moved the release to \"{{release.status}}\".\n\n{{release.comment}}",
  },
  {
    module: "purchase",
    event: "purchase.approval.approver",
    label: "Purchase order waiting for approval",
    audience: "Approvers of the step",
    subject: "[{{purchase.ref}}] Purchase order waiting for approval ({{purchase.step}}): {{purchase.title}}",
    body: "{{actor.name}} asks for approval of {{purchase.ref}}: {{purchase.title}}.\n\nApproval step: {{purchase.step}}.\n\nTotal: {{purchase.total}}.",
  },
  {
    module: "purchase",
    event: "purchase.decided.requester",
    label: "Purchase order approved or rejected",
    audience: "Who raised the order",
    subject: "[{{purchase.ref}}] Purchase order {{purchase.decision}}: {{purchase.title}}",
    body: "{{actor.name}} {{purchase.decision}} {{purchase.ref}}: {{purchase.title}}.\n\n{{purchase.comment}}",
  },
  {
    module: "contract",
    event: "contract.ending.owner",
    label: "Contract ending soon",
    audience: "Owner and the people to notify",
    subject: "[{{contract.ref}}] Contract ending soon: {{contract.name}}",
    body: "{{contract.name}}{{contract.vendor}} ends in {{contract.days}}, on {{contract.endDate}}.\n\nRenew it, or let it end on purpose.",
  },
  {
    module: "asset",
    event: "asset.assigned.user",
    label: "Asset assigned, confirmation asked",
    audience: "The person the asset went to",
    subject: "Please confirm you received: {{asset.list}}",
    body: "Hello {{user.name}},\n\nThese have been assigned to you. Please confirm you have them:\n\n{{asset.list}}",
  },
  {
    module: "asset",
    event: "asset.expiry.technicians",
    label: "Warranties and licences ending soon",
    audience: "People chosen in asset settings",
    subject: "Ending soon: warranties and licences",
    body: "These end within the next {{asset.days}} days:\n\n{{asset.lines}}\n\nRenew what is still needed, or plan the replacement.",
  },
];

/** Replaces {{placeholders}}; unknown ones become empty strings. */
export function renderTemplate(template: string, values: Record<string, string | null | undefined>) {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => values[key] ?? "");
}
