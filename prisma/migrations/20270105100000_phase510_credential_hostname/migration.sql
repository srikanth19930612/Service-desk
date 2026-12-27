-- Phase 510: a kept login has its host name beside its address.
ALTER TABLE "Credential" ADD COLUMN "hostname" TEXT;
