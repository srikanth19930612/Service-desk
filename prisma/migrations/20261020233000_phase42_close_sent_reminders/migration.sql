-- Before Phase 42 a reminder left every list once it was sent. Reminders now stay open until
-- they are completed, so those sent earlier are marked completed at the time they were sent
-- (the previous migration gave them "email at the time" and emailedAt = sentAt).
UPDATE "Reminder"
SET "completedAt" = "sentAt"
WHERE "completedAt" IS NULL AND "sentAt" IS NOT NULL AND "emailBefore" = 0 AND "emailedAt" = "sentAt";
