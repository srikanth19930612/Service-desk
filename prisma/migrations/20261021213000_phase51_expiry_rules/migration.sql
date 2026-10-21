-- The warranty and licence reminders move from Asset settings to two notification rules.
-- Each keeps today's behaviour: the same number of days, the same people (an empty list
-- meant everyone who administers assets, so those people are written in), and the old rule's
-- on/off state. Days 0 meant no reminders: the rules start off. Nothing is written on an
-- empty database, where the rules keep their defaults.
WITH cfg AS (
  SELECT COALESCE((s.value->>'expiryReminderDays')::int, 30) AS days,
         COALESCE(s.value->'expiryNotifyUserIds', '[]'::jsonb) AS ids
  FROM (SELECT (SELECT value FROM "Setting" WHERE key = 'assets') AS value) s
), old AS (
  SELECT COALESCE((SELECT enabled FROM "NotificationTemplate" WHERE event = 'asset.expiry.technicians'), true) AS enabled
), admins AS (
  SELECT COALESCE(jsonb_agg(DISTINCT u.id), '[]'::jsonb) AS ids
  FROM "User" u
  JOIN "UserRole" ur ON ur."userId" = u.id
  JOIN "RolePermission" rp ON rp."roleId" = ur."roleId"
  WHERE rp.module = 'admin.assets' AND u."isActive" AND u."userType" = 'TECHNICIAN'
)
INSERT INTO "NotificationTemplate" (id, event, enabled, subject, body, recipients, "leadDays", "updatedAt")
SELECT 'p51_' || replace(e.event, '.', '_'), e.event, cfg.days > 0 AND old.enabled, e.subject, e.body,
       CASE WHEN jsonb_array_length(cfg.ids) > 0 THEN cfg.ids ELSE admins.ids END,
       NULLIF(cfg.days, 0), now()
FROM cfg, old, admins, (VALUES
    ('asset.warranty.soon', 'Warranties ending soon', E'These warranties end within the next {{asset.days}} days:\n\n{{asset.lines}}\n\nRenew what is still needed, or plan the replacement.'),
    ('asset.license.soon', 'Software licences ending soon', E'These licences end within the next {{asset.days}} days:\n\n{{asset.lines}}\n\nRenew what is still needed.')
) AS e(event, subject, body)
WHERE EXISTS (SELECT 1 FROM "User")
ON CONFLICT (event) DO NOTHING;

DELETE FROM "NotificationTemplate" WHERE event = 'asset.expiry.technicians';
