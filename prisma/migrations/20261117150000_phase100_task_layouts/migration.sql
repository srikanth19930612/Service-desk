-- AlterTable
ALTER TABLE "RequestTask" ADD COLUMN     "templateId" TEXT;

-- AlterTable
ALTER TABLE "TaskTemplate" ADD COLUMN     "layoutId" TEXT;

-- CreateTable
CREATE TABLE "TaskLayout" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "comments" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sections" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskLayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskLayout_name_key" ON "TaskLayout"("name");

-- AddForeignKey
ALTER TABLE "RequestTask" ADD CONSTRAINT "RequestTask_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "TaskLayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- At most one default layout.
CREATE UNIQUE INDEX "TaskLayout_one_default" ON "TaskLayout"("isDefault") WHERE "isDefault";
