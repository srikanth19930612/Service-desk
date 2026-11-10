-- CreateTable
CREATE TABLE "ContractPurchaseOrder" (
    "contractId" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractPurchaseOrder_pkey" PRIMARY KEY ("contractId","purchaseOrderId")
);

-- CreateIndex
CREATE INDEX "ContractPurchaseOrder_purchaseOrderId_idx" ON "ContractPurchaseOrder"("purchaseOrderId");

-- AddForeignKey
ALTER TABLE "ContractPurchaseOrder" ADD CONSTRAINT "ContractPurchaseOrder_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractPurchaseOrder" ADD CONSTRAINT "ContractPurchaseOrder_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

