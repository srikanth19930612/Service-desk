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

export type NotificationEvent = {
  event: string;
  label: string;
  audience: string;
  subject: string;
  body: string;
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
];

/** Replaces {{placeholders}}; unknown ones become empty strings. */
export function renderTemplate(template: string, values: Record<string, string | null | undefined>) {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => values[key] ?? "");
}
