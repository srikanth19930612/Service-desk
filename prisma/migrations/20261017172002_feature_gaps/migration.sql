-- CreateEnum
CREATE TYPE "ResponseKind" AS ENUM ('REPLY', 'RESOLUTION');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'TEXTAREA', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT', 'CHECKBOX');

-- CreateEnum
CREATE TYPE "FormRuleScope" AS ENUM ('ALL', 'INCIDENT', 'SERVICE_REQUEST');

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "ResponseTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ResponseKind" NOT NULL DEFAULT 'REPLY',
    "body" TEXT NOT NULL,
    "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResponseTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolutionRevision" (
    "id" TEXT NOT NULL,
    "solutionId" TEXT NOT NULL,
    "version" INTEGER,
    "status" "RevisionStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topicId" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "authorId" TEXT,
    "decidedById" TEXT,
    "reviewComment" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "SolutionRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomField" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "CustomFieldType" NOT NULL DEFAULT 'TEXT',
    "options" JSONB NOT NULL DEFAULT '[]',
    "helpText" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "showInPortal" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" "FormRuleScope" NOT NULL DEFAULT 'ALL',
    "templateId" TEXT,
    "conditions" JSONB NOT NULL DEFAULT '{"match":"all","conditions":[]}',
    "actions" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FormRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResponseTemplate_name_key" ON "ResponseTemplate"("name");

-- CreateIndex
CREATE INDEX "SolutionRevision_solutionId_status_idx" ON "SolutionRevision"("solutionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SolutionRevision_solutionId_version_key" ON "SolutionRevision"("solutionId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CustomField_key_key" ON "CustomField"("key");

-- CreateIndex
CREATE UNIQUE INDEX "FormRule_name_key" ON "FormRule"("name");

-- AddForeignKey
ALTER TABLE "SolutionRevision" ADD CONSTRAINT "SolutionRevision_solutionId_fkey" FOREIGN KEY ("solutionId") REFERENCES "Solution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionRevision" ADD CONSTRAINT "SolutionRevision_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionRevision" ADD CONSTRAINT "SolutionRevision_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormRule" ADD CONSTRAINT "FormRule_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "RequestTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every article that is already published starts its history as version 1.
INSERT INTO "SolutionRevision" ("id", "solutionId", "version", "status", "title", "content", "keywords", "topicId", "isPublic", "authorId", "decidedById", "createdAt", "decidedAt")
SELECT 'rev_' || s."id", s."id", 1, 'APPROVED', s."title", s."content", s."keywords", s."topicId", s."isPublic", s."authorId", s."approvedById", s."updatedAt", s."updatedAt"
FROM "Solution" s WHERE s."status" = 'APPROVED';

-- At most one pending revision per article.
CREATE UNIQUE INDEX "SolutionRevision_one_pending" ON "SolutionRevision" ("solutionId") WHERE "status" = 'PENDING';
