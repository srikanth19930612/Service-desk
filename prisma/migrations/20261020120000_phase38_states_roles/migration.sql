-- Phase 38: CI states, project statuses and project roles become Setup lists.
-- The built-in rows get fixed ids so the column defaults and the backfill can name them.

-- The old enums share their names with the new tables (every table gets a type of its own
-- name), so they move aside first and are dropped once the columns are converted.
ALTER TYPE "ProjectStatus" RENAME TO "ProjectStatus_old";
ALTER TYPE "ProjectRole" RENAME TO "ProjectRole_old";

-- CreateEnum
CREATE TYPE "CiStateType" AS ENUM ('ACTIVE', 'END_OF_LIFE');
CREATE TYPE "ProjectStatusType" AS ENUM ('PENDING', 'COMPLETED');
CREATE TYPE "ProjectVisibility" AS ENUM ('ALL_PROJECTS', 'PROJECTS', 'MILESTONES', 'TASKS');

-- CreateTable
CREATE TABLE "CiState" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "CiStateType" NOT NULL DEFAULT 'ACTIVE',
    "color" TEXT,
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CiState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProjectStatus" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "statusType" "ProjectStatusType" NOT NULL DEFAULT 'PENDING',
    "color" TEXT,
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectStatus_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProjectRole" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "permissions" JSONB NOT NULL DEFAULT '{}',
    "visibility" "ProjectVisibility" NOT NULL DEFAULT 'PROJECTS',
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CiState_name_key" ON "CiState"("name");
CREATE UNIQUE INDEX "CiState_systemKey_key" ON "CiState"("systemKey");
CREATE UNIQUE INDEX "ProjectStatus_name_key" ON "ProjectStatus"("name");
CREATE UNIQUE INDEX "ProjectStatus_systemKey_key" ON "ProjectStatus"("systemKey");
CREATE UNIQUE INDEX "ProjectRole_name_key" ON "ProjectRole"("name");
CREATE UNIQUE INDEX "ProjectRole_systemKey_key" ON "ProjectRole"("systemKey");

-- Built-in rows
INSERT INTO "CiState" ("id", "name", "description", "type", "color", "systemKey", "sortOrder", "updatedAt") VALUES
  ('cistate_operational', 'Operational', 'In service and working.', 'ACTIVE', '#16a34a', 'operational', 1, CURRENT_TIMESTAMP),
  ('cistate_non_operational', 'Non-operational', 'In service but not working.', 'ACTIVE', '#dc2626', 'non_operational', 2, CURRENT_TIMESTAMP),
  ('cistate_maintenance', 'Maintenance', 'Taken out for maintenance.', 'ACTIVE', '#d97706', 'maintenance', 3, CURRENT_TIMESTAMP),
  ('cistate_planned', 'Planned', 'Not in service yet.', 'ACTIVE', '#2563eb', 'planned', 4, CURRENT_TIMESTAMP),
  ('cistate_decommissioned', 'Decommissioned', 'Out of service for good; kept for history.', 'END_OF_LIFE', '#94a3b8', 'decommissioned', 5, CURRENT_TIMESTAMP);

INSERT INTO "ProjectStatus" ("id", "name", "description", "statusType", "color", "systemKey", "sortOrder", "updatedAt") VALUES
  ('pstatus_open', 'Open', 'Not started yet.', 'PENDING', '#2563eb', 'open', 1, CURRENT_TIMESTAMP),
  ('pstatus_in_progress', 'In progress', 'Work has started.', 'PENDING', '#16a34a', 'in_progress', 2, CURRENT_TIMESTAMP),
  ('pstatus_on_hold', 'On hold', 'Paused for now.', 'PENDING', '#d97706', 'on_hold', 3, CURRENT_TIMESTAMP),
  ('pstatus_closed', 'Closed', 'Finished.', 'COMPLETED', '#475569', 'closed', 4, CURRENT_TIMESTAMP),
  ('pstatus_canceled', 'Canceled', 'Stopped before it was finished.', 'COMPLETED', '#94a3b8', 'canceled', 5, CURRENT_TIMESTAMP);

INSERT INTO "ProjectRole" ("id", "name", "description", "permissions", "visibility", "systemKey", "sortOrder", "updatedAt") VALUES
  ('prole_admin', 'Project admin', 'Full control over every project.',
   '{"projects":{"full":true,"view":true,"add":true,"edit":true,"delete":true},"milestones":{"full":true,"view":true,"add":true,"edit":true,"delete":true},"tasks":{"full":true,"view":true,"add":true,"edit":true,"delete":true}}',
   'ALL_PROJECTS', 'admin', 1, CURRENT_TIMESTAMP),
  ('prole_manager', 'Project manager', 'Leads the projects they belong to, with full control over them.',
   '{"projects":{"full":true,"view":true,"add":true,"edit":true,"delete":true},"milestones":{"full":true,"view":true,"add":true,"edit":true,"delete":true},"tasks":{"full":true,"view":true,"add":true,"edit":true,"delete":true}}',
   'PROJECTS', 'manager', 2, CURRENT_TIMESTAMP),
  ('prole_leader', 'Team leader', 'Leads part of a project: full control over the milestones they own.',
   '{"projects":{"full":false,"view":true,"add":false,"edit":false,"delete":false},"milestones":{"full":true,"view":true,"add":true,"edit":true,"delete":true},"tasks":{"full":true,"view":true,"add":true,"edit":true,"delete":true}}',
   'MILESTONES', 'leader', 3, CURRENT_TIMESTAMP),
  ('prole_member', 'Team member', 'Works on the project''s tasks.',
   '{"projects":{"full":false,"view":true,"add":false,"edit":false,"delete":false},"milestones":{"full":false,"view":true,"add":false,"edit":false,"delete":false},"tasks":{"full":false,"view":true,"add":true,"edit":true,"delete":false}}',
   'PROJECTS', 'member', 4, CURRENT_TIMESTAMP),
  ('prole_stakeholder', 'Stakeholder', 'Follows the project without changing it.',
   '{"projects":{"full":false,"view":true,"add":false,"edit":false,"delete":false},"milestones":{"full":false,"view":true,"add":false,"edit":false,"delete":false},"tasks":{"full":false,"view":true,"add":false,"edit":false,"delete":false}}',
   'PROJECTS', 'stakeholder', 5, CURRENT_TIMESTAMP);

-- CIs: status -> stateId
ALTER TABLE "Ci" ADD COLUMN "stateId" TEXT NOT NULL DEFAULT 'cistate_operational';
UPDATE "Ci" SET "stateId" = CASE "status"
  WHEN 'PLANNED' THEN 'cistate_planned'
  WHEN 'MAINTENANCE' THEN 'cistate_maintenance'
  WHEN 'RETIRED' THEN 'cistate_decommissioned'
  ELSE 'cistate_operational' END;
ALTER TABLE "Ci" DROP COLUMN "status";
DROP TYPE "CiStatus";

-- Projects: status -> statusId
DROP INDEX "Project_status_idx";
ALTER TABLE "Project" ADD COLUMN "statusId" TEXT NOT NULL DEFAULT 'pstatus_open';
UPDATE "Project" SET "statusId" = CASE "status"
  WHEN 'ACTIVE' THEN 'pstatus_in_progress'
  WHEN 'ON_HOLD' THEN 'pstatus_on_hold'
  WHEN 'COMPLETED' THEN 'pstatus_closed'
  WHEN 'CANCELLED' THEN 'pstatus_canceled'
  ELSE 'pstatus_open' END;
ALTER TABLE "Project" DROP COLUMN "status";
DROP TYPE "ProjectStatus_old";
CREATE INDEX "Project_statusId_idx" ON "Project"("statusId");

-- Saved project reports filtered or drilled by status keep their meaning: codes become ids.
CREATE TEMP TABLE "_p38_status_map" ("code" TEXT, "id" TEXT);
INSERT INTO "_p38_status_map" VALUES
  ('PLANNED', 'pstatus_open'), ('ACTIVE', 'pstatus_in_progress'), ('ON_HOLD', 'pstatus_on_hold'),
  ('COMPLETED', 'pstatus_closed'), ('CANCELLED', 'pstatus_canceled');
UPDATE "Report" r SET "config" = jsonb_set(r."config", '{filters,status}', (
    SELECT COALESCE(jsonb_agg(COALESCE(m."id", e.v)), '[]'::jsonb)
    FROM jsonb_array_elements_text(r."config"->'filters'->'status') AS e(v)
    LEFT JOIN "_p38_status_map" m ON m."code" = e.v))
  WHERE r."config"->>'dataset' = 'projects' AND jsonb_typeof(r."config"->'filters'->'status') = 'array';
UPDATE "Report" r SET "config" = jsonb_set(r."config", '{drill}', (
    SELECT COALESCE(jsonb_agg(CASE WHEN d->>'group' = 'status' AND m."id" IS NOT NULL THEN jsonb_set(d, '{key}', to_jsonb(m."id")) ELSE d END), '[]'::jsonb)
    FROM jsonb_array_elements(r."config"->'drill') AS d
    LEFT JOIN "_p38_status_map" m ON m."code" = d->>'key'))
  WHERE r."config"->>'dataset' = 'projects' AND jsonb_typeof(r."config"->'drill') = 'array';
DROP TABLE "_p38_status_map";

-- Project members: role -> roleId
ALTER TABLE "ProjectMember" ADD COLUMN "roleId" TEXT NOT NULL DEFAULT 'prole_member';
UPDATE "ProjectMember" SET "roleId" = CASE "role"
  WHEN 'MANAGER' THEN 'prole_manager'
  WHEN 'STAKEHOLDER' THEN 'prole_stakeholder'
  ELSE 'prole_member' END;
ALTER TABLE "ProjectMember" DROP COLUMN "role";
DROP TYPE "ProjectRole_old";

-- Milestone owners
ALTER TABLE "ProjectMilestone" ADD COLUMN "ownerId" TEXT;

-- AddForeignKey
ALTER TABLE "Ci" ADD CONSTRAINT "Ci_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "CiState"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Project" ADD CONSTRAINT "Project_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "ProjectStatus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "ProjectRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProjectMilestone" ADD CONSTRAINT "ProjectMilestone_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
