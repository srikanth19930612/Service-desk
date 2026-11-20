-- Phase 238: each person's Time Filter on a list (the request list's, as the reference remembers it).
-- One empty column; no rows change.
ALTER TABLE "User" ADD COLUMN "listTimeFilter" JSONB;
