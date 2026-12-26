-- Phase 480: the details the directory (Microsoft Entra ID) holds about a person and the desk had no place for.
-- Empty columns only: no row changes.
ALTER TABLE "User" ADD COLUMN "officeLocation" TEXT,
ADD COLUMN "company" TEXT,
ADD COLUMN "streetAddress" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "state" TEXT,
ADD COLUMN "postalCode" TEXT,
ADD COLUMN "country" TEXT,
ADD COLUMN "otherEmail" TEXT;
