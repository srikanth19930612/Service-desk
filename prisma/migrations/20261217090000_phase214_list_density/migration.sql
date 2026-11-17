-- Phase 214: each person's Table settings display density per list. One nullable column; no rows change.
ALTER TABLE "User" ADD COLUMN "listDensity" JSONB;
