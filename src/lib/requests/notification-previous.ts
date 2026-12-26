// Earlier standard texts of the notification rules (see ruleText in ./notification-events): add one here
// whenever a standard text changes, so desks that never edited it get the new one.
export const PREVIOUS_TEXTS: Record<string, { subject: string; body: string }[]> = {
  // Before Phase 439.
  "request.created.requester": [
    {
      subject: "[{{request.ref}}] We received your request: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nThanks for contacting the service desk. Your request {{request.ref}} has been logged and our team will look at it shortly.\n\nSubject: {{request.subject}}\n\nYou can reply to this email to add more information.\n\n{{request.portalLink}}",
    },
  ],
  "request.reply.requester": [
    {
      subject: "Re: [{{request.ref}}] {{request.subject}}",
      body: "{{comment.body}}\n\n--\n{{actor.name}}, Service Desk\nReference: {{request.ref}}",
    },
  ],
  "request.status.requester": [
    {
      subject: "[{{request.ref}}] Status is now {{request.status}}",
      body: "Hello {{requester.name}},\n\nThe status of your request {{request.ref}} ({{request.subject}}) changed to {{request.status}}.\n\n{{request.portalLink}}",
    },
  ],
  "request.resolved.requester": [
    {
      subject: "[{{request.ref}}] Resolved: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nWe have resolved your request {{request.ref}}.\n\nResolution:\n{{request.resolution}}\n\nIf the problem is not fixed, just reply to this email and we will reopen it.",
    },
  ],
  "request.closed.requester": [
    {
      subject: "[{{request.ref}}] Closed: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nYour request {{request.ref}} is now closed. Thank you for contacting the service desk.",
    },
  ],
  // Before Phase 447.
  "request.escalated": [
    {
      subject: "[{{request.ref}}] Escalated by {{actor.name}}: {{request.subject}}",
      body: '{{actor.name}} escalated {{request.ref}} "{{request.subject}}" from the self-service portal.\n\nReason: {{escalation.reason}}\n\nSent to: {{escalation.to}}\nTechnician: {{technician.name}}\nGroup: {{group.name}}\nStatus: {{request.status}}\nPriority: {{request.priority}}\n\nMark the escalation handled on the request page once it is dealt with.\n\n{{request.link}}',
    },
  ],
  "request.escalated_by_technician": [
    {
      subject: "[{{request.ref}}] Escalated by {{actor.name}}: {{request.subject}}",
      body: '{{actor.name}} escalated {{request.ref}} "{{request.subject}}".\n\nReason: {{escalation.reason}}\n\nSent to: {{escalation.to}}\nRequester: {{requester.name}}\nTechnician: {{technician.name}}\nGroup: {{group.name}}\nStatus: {{request.status}}\nPriority: {{request.priority}}\n\nThe requester is not notified. Mark the escalation handled on the request page once it is dealt with.\n\n{{request.link}}',
    },
  ],
  "request.escalation_handled.requester": [
    {
      subject: "[{{request.ref}}] Your escalation was handled: {{request.subject}}",
      body: "Hello {{requester.name}},\n\n{{actor.name}} has handled your escalation of {{request.ref}} ({{request.subject}}).\n\nNote: {{escalation.note}}\n\n{{request.portalLink}}",
    },
  ],
  "survey.requester": [
    {
      subject: "[{{request.ref}}] How did we do?",
      body: "Hello {{requester.name}},\n\nYour request {{request.ref}} ({{request.subject}}) is complete. We would value a minute of your time to tell us how it went:\n\n{{survey.link}}\n\nThank you.",
    },
  ],
  "request.cancelled.requester": [
    {
      subject: "[{{request.ref}}] Cancelled: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nYour request {{request.ref}} ({{request.subject}}) has been cancelled by {{actor.name}}.\n\nIf this is a mistake, reply to this email and we will look at it again.\n\n{{request.portalLink}}",
    },
  ],
  "request.assigned.requester": [
    {
      subject: "[{{request.ref}}] {{technician.name}} is working on your request",
      body: "Hello {{requester.name}},\n\nYour request {{request.ref}} \"{{request.subject}}\" is now with {{technician.name}}.\n\n{{request.portalLink}}",
    },
  ],
  "request.updated.requester": [
    {
      subject: "[{{request.ref}}] Your request was updated",
      body: "Hello {{requester.name}},\n\n{{actor.name}} updated your request {{request.ref}} \"{{request.subject}}\".\nStatus: {{request.status}}\n\n{{request.portalLink}}",
    },
  ],
  "request.note.requester": [
    {
      subject: "[{{request.ref}}] A note was added to your request",
      body: "Hello {{requester.name}},\n\n{{actor.name}} added a note to {{request.ref}}:\n\n{{comment.body}}\n\n{{request.portalLink}}",
    },
  ],
  "request.created.cc": [
    {
      subject: "[{{request.ref}}] New request: {{request.subject}}",
      body: "{{requester.name}} raised {{request.ref}} \"{{request.subject}}\" and asked for you to be kept informed.",
    },
  ],
  "request.resolved.cc": [
    {
      subject: "[{{request.ref}}] Resolved: {{request.subject}}",
      body: "{{request.ref}} \"{{request.subject}}\" was resolved.\n\n{{request.resolution}}",
    },
  ],
  "request.closed.cc": [
    {
      subject: "[{{request.ref}}] Closed: {{request.subject}}",
      body: "{{request.ref}} \"{{request.subject}}\" was closed.",
    },
  ],
  "request.reply_receipt.requester": [
    {
      subject: "[{{request.ref}}] We received your reply",
      body: "Hello {{requester.name}},\n\nYour reply on {{request.ref}} \"{{request.subject}}\" was added to the request.\n\n{{request.portalLink}}",
    },
  ],
  "request.approval.decided.requester": [
    {
      subject: "[{{request.ref}}] Your request was {{approval.decision}}: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nYour request {{request.ref}} \"{{request.subject}}\" was {{approval.decision}}.\n\n{{request.portalLink}}",
    },
  ],
  "request.sla.changed.requester": [
    {
      subject: "[{{request.ref}}] New target date: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nThe service level for {{request.ref}} \"{{request.subject}}\" changed to {{sla.name}}. It is now due by {{request.dueBy}}.\n\n{{request.portalLink}}",
    },
  ],
  "request.reopened_from_cancel.requester": [
    {
      subject: "[{{request.ref}}] Your request was reopened: {{request.subject}}",
      body: "Hello {{requester.name}},\n\n{{actor.name}} reopened your canceled request {{request.ref}} \"{{request.subject}}\".\n\n{{request.portalLink}}",
    },
  ],
  "request.cancel_rejected.requester": [
    {
      subject: "[{{request.ref}}] Your request stays open: {{request.subject}}",
      body: "Hello {{requester.name}},\n\n{{actor.name}} did not cancel {{request.ref}} \"{{request.subject}}\".\n\nReason: {{cancel.reason}}\n\n{{request.portalLink}}",
    },
  ],
  "request.approval.need_info.requester": [
    {
      subject: "[{{request.ref}}] Provide more information for an approval: {{request.subject}}",
      body: "Hello {{requester.name}},\n\n{{actor.name}} needs more information before deciding on {{request.ref}} \"{{request.subject}}\":\n\n{{approval.question}}\n\nAnswer it on your request (replying to this email only adds a message to the request):\n{{request.portalLink}}",
    },
  ],
  "request.editor.waiting.requester": [
    {
      subject: "[{{request.ref}}] Awaiting further updates from {{editor.name}}: {{request.subject}}",
      body: "Hello {{requester.name}},\n\nYour request {{request.ref}} \"{{request.subject}}\" is waiting for {{editor.name}} to fill in more details.\n\n{{request.portalLink}}",
    },
  ],
  "request.editor.updated.requester": [
    {
      subject: "[{{request.ref}}] Updated by {{editor.name}}: {{request.subject}}",
      body: "Hello {{requester.name}},\n\n{{editor.name}} has filled in the details of your request {{request.ref}} \"{{request.subject}}\".\n\n{{request.portalLink}}",
    },
  ],
};
