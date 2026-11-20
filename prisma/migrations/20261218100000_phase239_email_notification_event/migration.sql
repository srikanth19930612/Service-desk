-- Phase 239: the notification rule that sent each outgoing mail, so a request's conversation can show
-- its automatic notifications. One empty column; no rows change (older mails keep no event).
ALTER TABLE "EmailMessage" ADD COLUMN "notificationEvent" TEXT;
