-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "taxShipping" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "poApprovalLimit" DECIMAL(12,2);


-- An approval limit is never negative.
ALTER TABLE "User" ADD CONSTRAINT "User_poApprovalLimit_not_negative" CHECK ("poApprovalLimit" IS NULL OR "poApprovalLimit" >= 0);
