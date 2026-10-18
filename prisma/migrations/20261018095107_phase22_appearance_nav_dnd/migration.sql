-- AlterTable
ALTER TABLE "User" ADD COLUMN     "navTabs" JSONB,
ADD COLUMN     "notificationsPaused" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "uiAccent" DROP NOT NULL,
ALTER COLUMN "uiAccent" DROP DEFAULT,
ALTER COLUMN "uiTheme" DROP NOT NULL,
ALTER COLUMN "uiTheme" DROP DEFAULT;

-- The old defaults now mean "follow the organisation default" (which starts as the same).
UPDATE "User" SET "uiTheme" = NULL WHERE "uiTheme" = 'system';
UPDATE "User" SET "uiAccent" = NULL WHERE "uiAccent" = 'indigo';
