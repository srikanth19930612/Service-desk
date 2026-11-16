-- Phase 193: each person's Table settings refresh frequency per list. One nullable column; no rows change.
ALTER TABLE "User" ADD COLUMN "listRefresh" JSONB;
