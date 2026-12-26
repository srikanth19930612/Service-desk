-- Phase 448: one email thread per request. Phase 449: mails that did not arrive.
ALTER TABLE "EmailMessage" ADD COLUMN "sentSubject" TEXT,
ADD COLUMN "bounces" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "bouncedAt" TIMESTAMP(3);

CREATE INDEX "EmailMessage_bouncedAt_idx" ON "EmailMessage"("bouncedAt");

ALTER TABLE "Request" ADD COLUMN "mailSubject" TEXT,
ADD COLUMN "mailMessageId" TEXT;
