-- CreateTable
CREATE TABLE "RestoreDrill" (
    "id" SERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "backupName" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "seconds" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "details" JSONB,

    CONSTRAINT "RestoreDrill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RestoreDrill_at_idx" ON "RestoreDrill"("at");
