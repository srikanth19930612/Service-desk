-- AlterTable
ALTER TABLE "RecordField" ADD COLUMN     "productTypeId" TEXT;

-- AddForeignKey
ALTER TABLE "RecordField" ADD CONSTRAINT "RecordField_productTypeId_fkey" FOREIGN KEY ("productTypeId") REFERENCES "ProductType"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Only asset fields name a product type.
ALTER TABLE "RecordField" ADD CONSTRAINT "RecordField_product_type_asset_only" CHECK ("productTypeId" IS NULL OR "module" = 'ASSET');
CREATE INDEX "RecordField_productTypeId_idx" ON "RecordField"("productTypeId");
