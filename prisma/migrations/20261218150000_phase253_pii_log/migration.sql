-- Phase 253: the PII log, who did what with personal information.
CREATE TABLE "PiiLog" (
    "id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "subModule" TEXT,
    "action" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PII',
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PiiLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PiiLog_createdAt_idx" ON "PiiLog"("createdAt");
CREATE INDEX "PiiLog_module_idx" ON "PiiLog"("module");

ALTER TABLE "PiiLog" ADD CONSTRAINT "PiiLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;