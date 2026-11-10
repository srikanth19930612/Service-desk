-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "RequestTemplate" ADD COLUMN     "lifeCycleId" TEXT;

-- CreateTable
CREATE TABLE "LifeCycle" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LifeCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LifeCycleTransition" (
    "id" TEXT NOT NULL,
    "lifeCycleId" TEXT NOT NULL,
    "fromStatusId" TEXT NOT NULL,
    "toStatusId" TEXT NOT NULL,
    "requiredFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "onlyAssignee" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LifeCycleTransition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LifeCycle_name_key" ON "LifeCycle"("name");

-- CreateIndex
CREATE UNIQUE INDEX "LifeCycleTransition_lifeCycleId_fromStatusId_toStatusId_key" ON "LifeCycleTransition"("lifeCycleId", "fromStatusId", "toStatusId");

-- AddForeignKey
ALTER TABLE "RequestTemplate" ADD CONSTRAINT "RequestTemplate_lifeCycleId_fkey" FOREIGN KEY ("lifeCycleId") REFERENCES "LifeCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LifeCycleTransition" ADD CONSTRAINT "LifeCycleTransition_lifeCycleId_fkey" FOREIGN KEY ("lifeCycleId") REFERENCES "LifeCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LifeCycleTransition" ADD CONSTRAINT "LifeCycleTransition_fromStatusId_fkey" FOREIGN KEY ("fromStatusId") REFERENCES "Status"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LifeCycleTransition" ADD CONSTRAINT "LifeCycleTransition_toStatusId_fkey" FOREIGN KEY ("toStatusId") REFERENCES "Status"("id") ON DELETE CASCADE ON UPDATE CASCADE;
