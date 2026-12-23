-- Phase 417: a record that an administrator looked through who has access.
CREATE TABLE "AccessReview" (
    "id" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewerName" TEXT NOT NULL,
    "note" TEXT,
    "summary" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessReview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AccessReview_createdAt_idx" ON "AccessReview"("createdAt");

ALTER TABLE "AccessReview" ADD CONSTRAINT "AccessReview_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;