-- Phase 220: the lists whose favourite views a person pins as quick links. One column with an
-- empty default; no rows change.
ALTER TABLE "User" ADD COLUMN "pinnedFavouriteLists" TEXT[] DEFAULT ARRAY[]::TEXT[];
