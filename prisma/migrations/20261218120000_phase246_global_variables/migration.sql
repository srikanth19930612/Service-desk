-- Phase 246: Setup > Developer space > Global variables (named values webhook actions use).
CREATE TABLE "GlobalVariableGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "variables" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GlobalVariableGroup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GlobalVariableGroup_name_key" ON "GlobalVariableGroup"("name");
