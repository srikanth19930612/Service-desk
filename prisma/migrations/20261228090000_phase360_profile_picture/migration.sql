-- Phase 360: a person's profile picture (My account). The stored file's key, its type as checked from
-- the file's own bytes, and a token that changes with every upload (it sits in the picture's address).
-- All null (everyone, until they upload one): initials show, as before.
ALTER TABLE "User" ADD COLUMN     "avatarKey" TEXT,
ADD COLUMN     "avatarType" TEXT,
ADD COLUMN     "avatarVersion" TEXT;
