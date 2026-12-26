-- Phase 490: categories, sub categories and items in an order of their own; items for incidents or
-- service requests only; an additional field whose choices follow the request's category.
ALTER TABLE "Category" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SubCategory" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Item" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "kind" "RequestKind";
ALTER TABLE "CustomField" ADD COLUMN "categoryChoices" JSONB,
  ADD COLUMN "portalPlacedOnly" BOOLEAN NOT NULL DEFAULT false;
