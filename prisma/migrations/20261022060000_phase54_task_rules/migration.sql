-- AlterTable
ALTER TABLE "ProjectTask" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "overdueNotifiedFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "RequestTask" ADD COLUMN     "overdueNotifiedFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN     "overdueNotifiedFor" TIMESTAMP(3);


-- Tasks already past their deadline when this ships count as told: only tasks that become
-- overdue later (or get a new deadline) send the overdue notice.
UPDATE "RequestTask" SET "overdueNotifiedFor" = COALESCE("scheduledEnd", "dueAt")
WHERE COALESCE("scheduledEnd", "dueAt") < now() AND status NOT IN ('COMPLETED', 'CANCELED');
UPDATE "WorkTask" SET "overdueNotifiedFor" = COALESCE("scheduledEnd", "dueAt")
WHERE COALESCE("scheduledEnd", "dueAt") < now() AND status NOT IN ('COMPLETED', 'CANCELED');
UPDATE "ProjectTask" SET "overdueNotifiedFor" = "dueDate"
WHERE "dueDate" < now() AND status NOT IN ('COMPLETED', 'CANCELED');
