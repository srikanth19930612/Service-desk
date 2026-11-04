-- Phase 140: linked changes become parent (fromId) and child (toId). A child has one parent, so
-- only the earliest link of each child is kept before the unique index is made.
DELETE FROM "ChangeLink" l
USING "ChangeLink" e
WHERE l."toId" = e."toId"
  AND (e."createdAt" < l."createdAt" OR (e."createdAt" = l."createdAt" AND e."fromId" < l."fromId"));

-- DropIndex
DROP INDEX "ChangeLink_toId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "ChangeLink_toId_key" ON "ChangeLink"("toId");
