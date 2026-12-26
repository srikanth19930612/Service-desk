-- Phase 447: an SLA escalation level can hand the request to the manager above whoever has it.
ALTER TABLE "SlaEscalation" ADD COLUMN "toManager" BOOLEAN NOT NULL DEFAULT false;
