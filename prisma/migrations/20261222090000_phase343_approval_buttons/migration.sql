-- Phase 343: Approve and Reject buttons in request approval emails. Stored templates still worded
-- exactly as the previous default get the new default; a template an admin changed is left alone
-- (they can add {{approval.buttons}} themselves).
UPDATE "NotificationTemplate"
SET "body" = E'Hello,\n\n{{actor.name}} asked for your approval on {{request.ref}} ({{request.subject}}) raised by {{requester.name}}.\n\n{{request.description}}\n\n{{approval.buttons}}\n\nAll your approvals:\n{{approvals.link}}'
WHERE "event" = 'approval.requested.approver'
  AND "body" = E'Hello,\n\n{{actor.name}} asked for your approval on {{request.ref}} ({{request.subject}}) raised by {{requester.name}}.\n\n{{request.description}}\n\nApprove or reject it here:\n{{approvals.link}}';

UPDATE "NotificationTemplate"
SET "body" = E'{{request.ref}} "{{request.subject}}" is still waiting for your approval.\n\n{{approval.buttons}}\n\nAll your approvals:\n{{approvals.link}}'
WHERE "event" = 'approval.reminder.approver'
  AND "body" = E'{{request.ref}} "{{request.subject}}" is still waiting for your approval.\n\n{{request.link}}';

UPDATE "NotificationTemplate"
SET "body" = E'{{requester.name}} answered on {{request.ref}} "{{request.subject}}".\n\nQuestion: {{approval.question}}\nAnswer: {{approval.answer}}\n\n{{approval.buttons}}\n\nAll your approvals:\n{{approvals.link}}'
WHERE "event" = 'approval.info_answered.approver'
  AND "body" = E'{{requester.name}} answered on {{request.ref}} "{{request.subject}}".\n\nQuestion: {{approval.question}}\nAnswer: {{approval.answer}}\n\nDecide on it here:\n{{approvals.link}}';