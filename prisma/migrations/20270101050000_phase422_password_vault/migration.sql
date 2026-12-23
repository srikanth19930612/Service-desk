-- Phase 422: the password vault. Logins kept for customers' systems, their sealed passwords (the
-- current one and the few before it), who did what with them, and the session's vault unlock.
-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "vaultUnlockedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Credential" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "siteId" TEXT,
    "assetId" TEXT,
    "systemName" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'other',
    "address" TEXT,
    "port" INTEGER,
    "username" TEXT,
    "notesSealed" TEXT,
    "rotateEveryDays" INTEGER,
    "passwordChangedAt" TIMESTAMP(3),
    "currentVersion" INTEGER NOT NULL DEFAULT 0,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CredentialSecret" (
    "id" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "sealed" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CredentialSecret_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CredentialEvent" (
    "id" TEXT NOT NULL,
    "credentialId" TEXT,
    "label" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "ipAddress" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CredentialEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Credential_customerId_idx" ON "Credential"("customerId");

-- CreateIndex
CREATE INDEX "Credential_siteId_idx" ON "Credential"("siteId");

-- CreateIndex
CREATE INDEX "Credential_assetId_idx" ON "Credential"("assetId");

-- CreateIndex
CREATE INDEX "Credential_systemName_idx" ON "Credential"("systemName");

-- CreateIndex
CREATE UNIQUE INDEX "CredentialSecret_credentialId_version_key" ON "CredentialSecret"("credentialId", "version");

-- CreateIndex
CREATE INDEX "CredentialEvent_credentialId_at_idx" ON "CredentialEvent"("credentialId", "at");

-- CreateIndex
CREATE INDEX "CredentialEvent_actorId_at_idx" ON "CredentialEvent"("actorId", "at");

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CredentialSecret" ADD CONSTRAINT "CredentialSecret_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "Credential"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CredentialSecret" ADD CONSTRAINT "CredentialSecret_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "Credential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
