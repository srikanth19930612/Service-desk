-- Phase 34: purchase orders can be closed (closure rules apply) and carry a required-by date.

-- AlterEnum
ALTER TYPE "PurchaseStatus" ADD VALUE 'CLOSED';

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "requiredBy" TIMESTAMP(3);

