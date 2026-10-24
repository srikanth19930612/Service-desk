-- CreateTable
CREATE TABLE "VendorItem" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "productId" TEXT,
    "serviceId" TEXT,
    "price" DECIMAL(12,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "periodMonths" INTEGER NOT NULL DEFAULT 0,
    "maintenanceVendorId" TEXT,
    "comments" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VendorItem_productId_idx" ON "VendorItem"("productId");

-- CreateIndex
CREATE INDEX "VendorItem_serviceId_idx" ON "VendorItem"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorItem_vendorId_productId_key" ON "VendorItem"("vendorId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorItem_vendorId_serviceId_key" ON "VendorItem"("vendorId", "serviceId");

-- AddForeignKey
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_maintenanceVendorId_fkey" FOREIGN KEY ("maintenanceVendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A row prices exactly one thing: a product or a service.
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_one_item" CHECK (num_nonnulls("productId", "serviceId") = 1);
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_price_check" CHECK ("price" >= 0);
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_tax_check" CHECK ("taxRate" >= 0 AND "taxRate" <= 100);
ALTER TABLE "VendorItem" ADD CONSTRAINT "VendorItem_period_check" CHECK ("periodMonths" >= 0 AND "periodMonths" <= 1200);
