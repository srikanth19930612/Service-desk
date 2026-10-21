-- AlterTable
ALTER TABLE "PurchaseInvoice" ADD COLUMN     "overdueNotifiedFor" DATE;

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "approvalRemindedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PurchaseNote" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseNote_orderId_createdAt_idx" ON "PurchaseNote"("orderId", "createdAt");

-- AddForeignKey
ALTER TABLE "PurchaseNote" ADD CONSTRAINT "PurchaseNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseNote" ADD CONSTRAINT "PurchaseNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Invoices already past their due date count as notified, so the new job does not mail a backlog.
UPDATE "PurchaseInvoice" SET "overdueNotifiedFor" = "dueDate" WHERE "dueDate" < CURRENT_DATE;
