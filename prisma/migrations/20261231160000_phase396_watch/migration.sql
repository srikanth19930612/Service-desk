-- Phase 396: alerts to a channel outside the desk (AlertPost), unexpected errors kept in the desk
-- (AppError), and the outcome of copying a backup to a shared folder (BackupJob).
-- New tables and nullable columns only: no row changes.
CREATE TABLE "AlertPost" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextTryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "gaveUpAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "AlertPost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AlertPost_sentAt_gaveUpAt_nextTryAt_idx" ON "AlertPost"("sentAt", "gaveUpAt", "nextTryAt");
CREATE INDEX "AlertPost_createdAt_idx" ON "AlertPost"("createdAt");

CREATE TABLE "AppError" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT,
    "place" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "digest" TEXT,
    "stack" TEXT,
    "version" TEXT,
    "count" INTEGER NOT NULL DEFAULT 1,
    "hourStart" TIMESTAMP(3) NOT NULL,
    "hourCount" INTEGER NOT NULL DEFAULT 1,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppError_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppError_fingerprint_key" ON "AppError"("fingerprint");
CREATE INDEX "AppError_lastAt_idx" ON "AppError"("lastAt");

ALTER TABLE "BackupJob"
    ADD COLUMN "copyStatus" TEXT,
    ADD COLUMN "copyFinishedAt" TIMESTAMP(3),
    ADD COLUMN "copyError" TEXT;
