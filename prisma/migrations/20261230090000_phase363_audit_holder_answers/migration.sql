-- Phase 363: an asset audit may ask the people who hold its assets to confirm them in the portal
-- (off for every existing audit), and an item keeps whose answer its status is and when it was given.
ALTER TABLE "AssetAudit" ADD COLUMN "askHolders" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "AssetAuditItem" ADD COLUMN "holderId" TEXT,
ADD COLUMN "holderAnsweredAt" TIMESTAMP(3);

ALTER TABLE "AssetAuditItem" ADD CONSTRAINT "AssetAuditItem_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The portal's Assets tab looks a person's open audit items up by their assets.
CREATE INDEX "AssetAuditItem_assetId_idx" ON "AssetAuditItem"("assetId");
