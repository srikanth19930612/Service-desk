-- Phase 344: portal home pages per user group.
-- CreateTable
CREATE TABLE "PortalPage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "userGroupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "columns" INTEGER NOT NULL DEFAULT 3,
    "widgets" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "showBanner" BOOLEAN NOT NULL DEFAULT true,
    "showTiles" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PortalPage_name_key" ON "PortalPage"("name");

-- CreateIndex
CREATE INDEX "PortalPage_isActive_sortOrder_idx" ON "PortalPage"("isActive", "sortOrder");
