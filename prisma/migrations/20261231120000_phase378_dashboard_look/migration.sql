-- Phase 378: a custom dashboard's width (fluid or fixed) and background tint.
ALTER TABLE "Dashboard" ADD COLUMN "width" TEXT NOT NULL DEFAULT 'fluid';
ALTER TABLE "Dashboard" ADD COLUMN "background" TEXT NOT NULL DEFAULT 'none';
