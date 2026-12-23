-- Phase 418: which version of the privacy notice a person acknowledged, and when.
ALTER TABLE "User" ADD COLUMN "privacyAckVersion" INTEGER;
ALTER TABLE "User" ADD COLUMN "privacyAckAt" TIMESTAMP(3);