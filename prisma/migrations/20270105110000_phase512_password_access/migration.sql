-- Phase 512: who may open Passwords, person by person. Adds only.
-- CreateEnum
CREATE TYPE "PasswordAccessLevel" AS ENUM ('USE', 'CHANGE');

-- CreateTable
CREATE TABLE "PasswordAccess" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "level" "PasswordAccessLevel" NOT NULL DEFAULT 'USE',
    "allSites" BOOLEAN NOT NULL DEFAULT false,
    "customerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "siteIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "givenById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PasswordAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordAccess_userId_key" ON "PasswordAccess"("userId");

-- AddForeignKey
ALTER TABLE "PasswordAccess" ADD CONSTRAINT "PasswordAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordAccess" ADD CONSTRAINT "PasswordAccess_givenById_fkey" FOREIGN KEY ("givenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
