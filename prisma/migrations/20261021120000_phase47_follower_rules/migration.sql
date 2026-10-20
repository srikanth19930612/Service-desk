-- The followers' one rule ("Reply, requester reply or note") became the reference's three:
-- technician replied, requester replied, note added. A saved copy of the old rule (switch,
-- subject, text) carries over to each of the three, then the old one goes.
INSERT INTO "NotificationTemplate" ("id", "event", "enabled", "subject", "body", "recipients", "updatedAt")
SELECT gen_random_uuid()::text, e.event, t."enabled", t."subject", t."body", t."recipients", now()
FROM "NotificationTemplate" t
CROSS JOIN (VALUES ('request.reply.followers'), ('request.requester_message.followers'), ('request.note.followers')) AS e(event)
WHERE t."event" = 'request.conversation.followers'
ON CONFLICT ("event") DO NOTHING;

DELETE FROM "NotificationTemplate" WHERE "event" = 'request.conversation.followers';
