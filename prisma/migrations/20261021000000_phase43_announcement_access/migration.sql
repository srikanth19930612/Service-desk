-- CreateEnum
CREATE TYPE "AnnouncementAccess" AS ENUM ('PRIVATE', 'PUBLIC', 'SHARED');

-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "access" "AnnouncementAccess" NOT NULL DEFAULT 'PRIVATE',
ADD COLUMN     "shareAllTechnicians" BOOLEAN NOT NULL DEFAULT false;

-- Shown to requesters before = Public; console only = Private (technicians only).
UPDATE "Announcement" SET "access" = CASE WHEN "showToRequesters" THEN 'PUBLIC'::"AnnouncementAccess" ELSE 'PRIVATE'::"AnnouncementAccess" END;

ALTER TABLE "Announcement" DROP COLUMN "showToRequesters";

-- CreateTable
CREATE TABLE "AnnouncementShare" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "userGroupId" TEXT,
    "technicianGroupId" TEXT,

    CONSTRAINT "AnnouncementShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnnouncementComment" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "authorId" TEXT,
    "parentId" TEXT,
    "body" TEXT NOT NULL,
    "showToRequester" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),

    CONSTRAINT "AnnouncementComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnnouncementFollower" (
    "announcementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnnouncementFollower_pkey" PRIMARY KEY ("announcementId","userId")
);

-- CreateIndex
CREATE INDEX "AnnouncementShare_userGroupId_idx" ON "AnnouncementShare"("userGroupId");

-- CreateIndex
CREATE INDEX "AnnouncementShare_technicianGroupId_idx" ON "AnnouncementShare"("technicianGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "AnnouncementShare_announcementId_userGroupId_key" ON "AnnouncementShare"("announcementId", "userGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "AnnouncementShare_announcementId_technicianGroupId_key" ON "AnnouncementShare"("announcementId", "technicianGroupId");

-- CreateIndex
CREATE INDEX "AnnouncementComment_announcementId_createdAt_idx" ON "AnnouncementComment"("announcementId", "createdAt");

-- CreateIndex
CREATE INDEX "AnnouncementComment_parentId_idx" ON "AnnouncementComment"("parentId");

-- CreateIndex
CREATE INDEX "AnnouncementFollower_userId_idx" ON "AnnouncementFollower"("userId");

-- AddForeignKey
ALTER TABLE "AnnouncementShare" ADD CONSTRAINT "AnnouncementShare_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementShare" ADD CONSTRAINT "AnnouncementShare_userGroupId_fkey" FOREIGN KEY ("userGroupId") REFERENCES "UserGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementShare" ADD CONSTRAINT "AnnouncementShare_technicianGroupId_fkey" FOREIGN KEY ("technicianGroupId") REFERENCES "TechnicianGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementComment" ADD CONSTRAINT "AnnouncementComment_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementComment" ADD CONSTRAINT "AnnouncementComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementComment" ADD CONSTRAINT "AnnouncementComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "AnnouncementComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementFollower" ADD CONSTRAINT "AnnouncementFollower_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementFollower" ADD CONSTRAINT "AnnouncementFollower_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

