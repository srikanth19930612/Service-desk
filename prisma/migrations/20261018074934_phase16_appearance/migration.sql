-- AlterTable
ALTER TABLE "User" ADD COLUMN     "uiAccent" TEXT NOT NULL DEFAULT 'indigo',
ADD COLUMN     "uiTheme" TEXT NOT NULL DEFAULT 'system';
