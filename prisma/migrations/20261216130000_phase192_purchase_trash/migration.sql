-- Phase 192: Trashed Purchase Orders, as in the reference: Delete moves an order to the trash, from
-- where it is restored or deleted for good (after 30 days by itself). One new nullable column;
-- no rows change.
ALTER TABLE "PurchaseOrder" ADD COLUMN "deletedAt" TIMESTAMP(3);
