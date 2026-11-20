-- Phase 240: each person's order for request conversations ("newest" first; null: oldest first).
-- One empty column; no rows change.
ALTER TABLE "User" ADD COLUMN "conversationOrder" TEXT;
