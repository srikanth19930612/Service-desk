-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "warrantyRemindedFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Change" ADD COLUMN     "templateId" TEXT;

-- AlterTable
ALTER TABLE "SoftwareLicense" ADD COLUMN     "remindedForExpiry" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ChangeTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "changeTypeId" TEXT,
    "workflowId" TEXT,
    "preApproved" BOOLEAN NOT NULL DEFAULT false,
    "defaults" JSONB NOT NULL DEFAULT '{}',
    "tasks" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChangeTemplate_name_key" ON "ChangeTemplate"("name");

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChangeTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeTemplate" ADD CONSTRAINT "ChangeTemplate_changeTypeId_fkey" FOREIGN KEY ("changeTypeId") REFERENCES "ChangeType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeTemplate" ADD CONSTRAINT "ChangeTemplate_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ChangeWorkflow"("id") ON DELETE SET NULL ON UPDATE CASCADE;
