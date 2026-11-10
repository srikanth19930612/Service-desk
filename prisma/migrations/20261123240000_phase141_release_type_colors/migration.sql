-- AlterTable
ALTER TABLE "ReleaseType" ADD COLUMN     "color" TEXT;


-- The default release types take the colours of the change types of the same name.
UPDATE "ReleaseType" SET "color" = '#dc2626' WHERE "name" = 'Major' AND "color" IS NULL;
UPDATE "ReleaseType" SET "color" = '#ca8a04' WHERE "name" = 'Minor' AND "color" IS NULL;
UPDATE "ReleaseType" SET "color" = '#65a30d' WHERE "name" = 'Standard' AND "color" IS NULL;
UPDATE "ReleaseType" SET "color" = '#9333ea' WHERE "name" = 'Emergency' AND "color" IS NULL;
