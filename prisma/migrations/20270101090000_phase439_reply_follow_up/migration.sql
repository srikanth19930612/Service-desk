-- Phase 439: a reply that comes after the reopen window raises a new request, which names the closed
-- one it carries on. Adds one optional column; existing requests are unchanged.
ALTER TABLE "Request" ADD COLUMN "followUpOfId" TEXT;

CREATE INDEX "Request_followUpOfId_idx" ON "Request"("followUpOfId");

ALTER TABLE "Request" ADD CONSTRAINT "Request_followUpOfId_fkey" FOREIGN KEY ("followUpOfId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;
