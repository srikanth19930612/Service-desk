-- Phase 357: which requests besides their own a requester may read in the portal, per person.
-- Null (everyone, until an admin sets it): the portal setting decides, as before.
ALTER TABLE "User" ADD COLUMN     "requestViewScope" TEXT;
