-- Phase 503: a customer's own logo and colour, for its people in the portal. Empty: the desk's own.
ALTER TABLE "Customer" ADD COLUMN     "accent" TEXT,
ADD COLUMN     "logoKey" TEXT,
ADD COLUMN     "logoType" TEXT;
