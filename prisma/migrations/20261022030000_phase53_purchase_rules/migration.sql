-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "overdueNotifiedFor" TIMESTAMP(3),
ADD COLUMN     "requestId" TEXT;

-- CreateIndex
CREATE INDEX "PurchaseOrder_requestId_idx" ON "PurchaseOrder"("requestId");

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Orders already overdue when this ships count as told: only orders that become overdue
-- later (or get a new required-by date) send the overdue notice.
UPDATE "PurchaseOrder" SET "overdueNotifiedFor" = "requiredBy"
WHERE "requiredBy" < now() AND status IN ('APPROVED', 'ORDERED', 'PARTLY_RECEIVED');
