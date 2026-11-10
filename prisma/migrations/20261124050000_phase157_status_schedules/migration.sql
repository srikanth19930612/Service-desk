-- CreateTable
CREATE TABLE "RequestStatusSchedule" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "runAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "failedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestStatusSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RequestStatusSchedule_requestId_key" ON "RequestStatusSchedule"("requestId");

-- CreateIndex
CREATE INDEX "RequestStatusSchedule_runAt_idx" ON "RequestStatusSchedule"("runAt");

-- AddForeignKey
ALTER TABLE "RequestStatusSchedule" ADD CONSTRAINT "RequestStatusSchedule_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestStatusSchedule" ADD CONSTRAINT "RequestStatusSchedule_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "Status"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestStatusSchedule" ADD CONSTRAINT "RequestStatusSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

