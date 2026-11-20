-- Phase 252: privacy settings. Additional fields can hold personal information (PII) and be erased
-- when a person is anonymized; the person keeps their row, marked with when it was anonymized.
ALTER TABLE "CustomField" ADD COLUMN "holdsPii" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CustomField" ADD COLUMN "eraseOnAnonymize" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RecordField" ADD COLUMN "holdsPii" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RecordField" ADD COLUMN "eraseOnAnonymize" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "anonymizedAt" TIMESTAMP(3);