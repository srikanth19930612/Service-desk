-- Phase 152: maintenance schedules numbered per kind (RQM-1, CHM-1, TKM-1), a log of their runs,
-- and the last run's outcome (the "Failed" state).

-- Numbers: existing schedules in the order they were made, per kind; then a sequence per kind.
ALTER TABLE "MaintenanceSchedule" ADD COLUMN "number" INTEGER;
UPDATE "MaintenanceSchedule" m SET "number" = n.rn
FROM (SELECT "id", row_number() OVER (PARTITION BY "kind" ORDER BY "createdAt", "id") AS rn FROM "MaintenanceSchedule") n
WHERE n."id" = m."id";
ALTER TABLE "MaintenanceSchedule" ALTER COLUMN "number" SET NOT NULL;
CREATE UNIQUE INDEX "MaintenanceSchedule_kind_number_key" ON "MaintenanceSchedule"("kind", "number");

CREATE SEQUENCE "maintenance_request_number_seq";
CREATE SEQUENCE "maintenance_change_number_seq";
CREATE SEQUENCE "maintenance_task_number_seq";
SELECT setval('maintenance_request_number_seq', COALESCE((SELECT max("number") FROM "MaintenanceSchedule" WHERE "kind" = 'REQUEST'), 0) + 1, false);
SELECT setval('maintenance_change_number_seq', COALESCE((SELECT max("number") FROM "MaintenanceSchedule" WHERE "kind" = 'CHANGE'), 0) + 1, false);
SELECT setval('maintenance_task_number_seq', COALESCE((SELECT max("number") FROM "MaintenanceSchedule" WHERE "kind" = 'TASK'), 0) + 1, false);

ALTER TABLE "MaintenanceSchedule" ADD COLUMN "lastRunFailed" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "MaintenanceRun" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "ok" BOOLEAN NOT NULL,
    "error" TEXT,
    "recordType" "MaintenanceKind" NOT NULL,
    "recordId" TEXT,
    "recordNumber" INTEGER,

    CONSTRAINT "MaintenanceRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MaintenanceRun_scheduleId_ranAt_idx" ON "MaintenanceRun"("scheduleId", "ranAt");
ALTER TABLE "MaintenanceRun" ADD CONSTRAINT "MaintenanceRun_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "MaintenanceSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Earlier runs, from the schedules' history: "Raised request #12", "Raised change #3",
-- "Raised task "<title>"", or the reason a run failed. Requests and changes are found by number;
-- a task by its title among the activities made within two minutes of the run.
INSERT INTO "MaintenanceRun" ("id", "scheduleId", "ranAt", "manual", "ok", "error", "recordType", "recordId", "recordNumber")
SELECT
  'mrun' || md5(a."id"),
  m."id",
  a."createdAt",
  a."action" = 'maintenance.generated',
  a."action" <> 'maintenance.failed',
  CASE WHEN a."action" = 'maintenance.failed' THEN a."changes"->>'detail' END,
  m."kind",
  CASE
    WHEN a."action" = 'maintenance.failed' THEN NULL
    WHEN m."kind" = 'REQUEST' THEN (SELECT r."id" FROM "Request" r WHERE r."number" = (substring(a."changes"->>'detail' FROM '^Raised request #([0-9]+)$'))::int)
    WHEN m."kind" = 'CHANGE' THEN (SELECT c."id" FROM "Change" c WHERE c."number" = (substring(a."changes"->>'detail' FROM '^Raised change #([0-9]+)$'))::int)
    ELSE (
      SELECT t."id" FROM "Activity" t
      WHERE t."title" = substring(a."changes"->>'detail' FROM '^Raised task "(.*)"$')
        AND t."createdAt" BETWEEN a."createdAt" - interval '2 minutes' AND a."createdAt" + interval '2 minutes'
      ORDER BY abs(extract(epoch FROM t."createdAt" - a."createdAt"))
      LIMIT 1
    )
  END,
  CASE
    WHEN a."action" = 'maintenance.failed' THEN NULL
    WHEN m."kind" = 'REQUEST' THEN (substring(a."changes"->>'detail' FROM '^Raised request #([0-9]+)$'))::int
    WHEN m."kind" = 'CHANGE' THEN (substring(a."changes"->>'detail' FROM '^Raised change #([0-9]+)$'))::int
  END
FROM "AuditLog" a
JOIN "MaintenanceSchedule" m ON m."id" = a."entityId"
WHERE a."entityType" = 'MaintenanceSchedule' AND a."action" IN ('maintenance.run', 'maintenance.generated', 'maintenance.failed');

-- A schedule whose last run failed shows as Failed.
UPDATE "MaintenanceSchedule" m SET "lastRunFailed" = true
WHERE (SELECT r."ok" FROM "MaintenanceRun" r WHERE r."scheduleId" = m."id" ORDER BY r."ranAt" DESC, r."id" DESC LIMIT 1) = false;
