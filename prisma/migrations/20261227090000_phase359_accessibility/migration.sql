-- Phase 359: each person's accessibility options (My account), one JSON value for the whole group.
-- Null (everyone, until they choose): every option is off, so nobody's screen changes.
ALTER TABLE "User" ADD COLUMN     "accessibility" JSONB;
