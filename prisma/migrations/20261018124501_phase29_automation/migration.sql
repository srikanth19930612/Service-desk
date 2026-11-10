-- AlterTable
ALTER TABLE "ApprovalStage" ADD COLUMN     "anyone" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CustomAction" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trigger" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "RequestKind",
    "siteId" TEXT,
    "onCreate" BOOLEAN NOT NULL DEFAULT true,
    "onUpdate" BOOLEAN NOT NULL DEFAULT false,
    "onDelete" BOOLEAN NOT NULL DEFAULT false,
    "executeDuring" TEXT NOT NULL DEFAULT 'ANY',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "criteria" JSONB NOT NULL DEFAULT '{"match":"all","conditions":[]}',
    "actionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trigger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestTimer" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "lastTickAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestTimer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookCall" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "requestId" TEXT,
    "url" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "headers" JSONB NOT NULL DEFAULT '{}',
    "body" TEXT,
    "statusCode" INTEGER,
    "error" TEXT,
    "durationMs" INTEGER,
    "attemptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomMenuItem" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomMenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomAction_name_key" ON "CustomAction"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Trigger_name_key" ON "Trigger"("name");

-- CreateIndex
CREATE INDEX "RequestTimer_status_endsAt_idx" ON "RequestTimer"("status", "endsAt");

-- CreateIndex
CREATE INDEX "RequestTimer_requestId_idx" ON "RequestTimer"("requestId");

-- CreateIndex
CREATE INDEX "WebhookCall_attemptedAt_createdAt_idx" ON "WebhookCall"("attemptedAt", "createdAt");

-- CreateIndex
CREATE INDEX "WebhookCall_actionId_createdAt_idx" ON "WebhookCall"("actionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomMenuItem_label_key" ON "CustomMenuItem"("label");

-- AddForeignKey
ALTER TABLE "Trigger" ADD CONSTRAINT "Trigger_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestTimer" ADD CONSTRAINT "RequestTimer_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestTimer" ADD CONSTRAINT "RequestTimer_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "CustomAction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookCall" ADD CONSTRAINT "WebhookCall_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "CustomAction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomMenuItem" ADD CONSTRAINT "CustomMenuItem_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "CustomAction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
