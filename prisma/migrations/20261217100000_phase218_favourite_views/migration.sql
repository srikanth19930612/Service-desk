-- Phase 218: each person's favourite views per list. One nullable column; no rows change.
ALTER TABLE "User" ADD COLUMN "favouriteViews" JSONB;
