-- Phase 39: change and release roles with per-stage View / Edit / Approve, and stage sign-offs.
-- CreateEnum
CREATE TYPE "StageRolePlayedBy" AS ENUM ('ALL_USERS', 'TECHNICIANS');

-- CreateTable
CREATE TABLE "StageRole" (
    "id" TEXT NOT NULL,
    "module" "StageModule" NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "playedBy" "StageRolePlayedBy" NOT NULL DEFAULT 'TECHNICIANS',
    "permissions" JSONB NOT NULL DEFAULT '{}',
    "editEarlier" BOOLEAN NOT NULL DEFAULT false,
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StageRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRoleHolder" (
    "changeId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "ChangeRoleHolder_pkey" PRIMARY KEY ("changeId","roleId")
);

-- CreateTable
CREATE TABLE "ReleaseRoleHolder" (
    "releaseId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "ReleaseRoleHolder_pkey" PRIMARY KEY ("releaseId","roleId")
);

-- CreateTable
CREATE TABLE "StageApproval" (
    "id" TEXT NOT NULL,
    "changeId" TEXT,
    "releaseId" TEXT,
    "stage" TEXT NOT NULL,
    "userId" TEXT,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StageApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StageRole_module_key_key" ON "StageRole"("module", "key");

-- CreateIndex
CREATE UNIQUE INDEX "StageRole_module_name_key" ON "StageRole"("module", "name");

-- CreateIndex
CREATE INDEX "ChangeRoleHolder_userId_idx" ON "ChangeRoleHolder"("userId");

-- CreateIndex
CREATE INDEX "ReleaseRoleHolder_userId_idx" ON "ReleaseRoleHolder"("userId");

-- CreateIndex
CREATE INDEX "StageApproval_changeId_stage_idx" ON "StageApproval"("changeId", "stage");

-- CreateIndex
CREATE INDEX "StageApproval_releaseId_stage_idx" ON "StageApproval"("releaseId", "stage");

-- AddForeignKey
ALTER TABLE "ChangeRoleHolder" ADD CONSTRAINT "ChangeRoleHolder_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRoleHolder" ADD CONSTRAINT "ChangeRoleHolder_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "StageRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRoleHolder" ADD CONSTRAINT "ChangeRoleHolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseRoleHolder" ADD CONSTRAINT "ReleaseRoleHolder_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseRoleHolder" ADD CONSTRAINT "ReleaseRoleHolder_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "StageRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseRoleHolder" ADD CONSTRAINT "ReleaseRoleHolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageApproval" ADD CONSTRAINT "StageApproval_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageApproval" ADD CONSTRAINT "StageApproval_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageApproval" ADD CONSTRAINT "StageApproval_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Built-in roles: the record's own columns and the CAB, with the default stage grid.
INSERT INTO "StageRole" ("id", "module", "key", "name", "description", "playedBy", "permissions", "editEarlier", "systemKey", "sortOrder", "updatedAt") VALUES
  ('crole_requester', 'CHANGE', 'requester', 'Requester', 'Anyone in the organisation who raises the change.', 'ALL_USERS', '{"submission":{"view":true,"edit":true,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":false},"implementation":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"close":{"view":true,"edit":false,"approve":false}}', false, 'requester', 1, CURRENT_TIMESTAMP),
  ('crole_owner', 'CHANGE', 'owner', 'Change owner', 'Responsible for the change as a whole.', 'TECHNICIANS', '{"submission":{"view":true,"edit":true,"approve":false},"planning":{"view":true,"edit":true,"approve":false},"cab":{"view":true,"edit":true,"approve":false},"implementation":{"view":true,"edit":true,"approve":true},"uat":{"view":true,"edit":true,"approve":false},"release":{"view":true,"edit":true,"approve":true},"review":{"view":true,"edit":true,"approve":false},"close":{"view":true,"edit":true,"approve":false}}', true, 'owner', 2, CURRENT_TIMESTAMP),
  ('crole_manager', 'CHANGE', 'manager', 'Change manager', 'Oversees the change process and its quality.', 'TECHNICIANS', '{"submission":{"view":true,"edit":true,"approve":false},"planning":{"view":true,"edit":true,"approve":false},"cab":{"view":true,"edit":true,"approve":false},"implementation":{"view":true,"edit":true,"approve":false},"uat":{"view":true,"edit":true,"approve":false},"release":{"view":true,"edit":true,"approve":false},"review":{"view":true,"edit":true,"approve":false},"close":{"view":true,"edit":true,"approve":false}}', true, 'manager', 3, CURRENT_TIMESTAMP),
  ('crole_implementer', 'CHANGE', 'implementer', 'Implementer', 'Carries out the change.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":false},"implementation":{"view":true,"edit":true,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"close":{"view":true,"edit":false,"approve":false}}', false, 'implementer', 4, CURRENT_TIMESTAMP),
  ('crole_reviewer', 'CHANGE', 'reviewer', 'Reviewer', 'Reviews how the change went.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":false},"implementation":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":true,"approve":true},"close":{"view":true,"edit":false,"approve":false}}', false, 'reviewer', 5, CURRENT_TIMESTAMP),
  ('crole_lineManager', 'CHANGE', 'lineManager', 'Line manager', 'Accountable for the change over its life.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":false},"implementation":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"close":{"view":true,"edit":false,"approve":false}}', false, 'lineManager', 6, CURRENT_TIMESTAMP),
  ('crole_uatOwner', 'CHANGE', 'uatOwner', 'UAT owner', 'Runs the user acceptance tests.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":false},"implementation":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":true,"approve":true},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"close":{"view":true,"edit":false,"approve":false}}', false, 'uatOwner', 7, CURRENT_TIMESTAMP),
  ('crole_approver', 'CHANGE', 'approver', 'Change approver', 'Signs off the change at submission.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":true},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":false},"implementation":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"close":{"view":true,"edit":false,"approve":false}}', false, 'approver', 8, CURRENT_TIMESTAMP),
  ('crole_cab', 'CHANGE', 'cab', 'CAB', 'The change advisory board: votes in the CAB evaluation stage.', 'ALL_USERS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"cab":{"view":true,"edit":false,"approve":true},"implementation":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"release":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"close":{"view":true,"edit":false,"approve":false}}', false, 'cab', 9, CURRENT_TIMESTAMP),
  ('rrole_requester', 'RELEASE', 'requester', 'Requester', 'Asks for the release and sets out what it needs.', 'ALL_USERS', '{"submission":{"view":true,"edit":true,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"development":{"view":true,"edit":false,"approve":false},"testing":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"deployment":{"view":true,"edit":false,"approve":false},"training":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"closure":{"view":true,"edit":false,"approve":false}}', false, 'requester', 1, CURRENT_TIMESTAMP),
  ('rrole_manager', 'RELEASE', 'manager', 'Release manager', 'Oversees the release process and its quality.', 'TECHNICIANS', '{"submission":{"view":true,"edit":true,"approve":false},"planning":{"view":true,"edit":true,"approve":false},"development":{"view":true,"edit":true,"approve":false},"testing":{"view":true,"edit":true,"approve":false},"uat":{"view":true,"edit":true,"approve":false},"deployment":{"view":true,"edit":true,"approve":false},"training":{"view":true,"edit":true,"approve":false},"review":{"view":true,"edit":true,"approve":false},"closure":{"view":true,"edit":true,"approve":false}}', true, 'manager', 2, CURRENT_TIMESTAMP),
  ('rrole_engineer', 'RELEASE', 'engineer', 'Release engineer', 'Plans, builds and deploys the release and trains its users.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":true,"approve":false},"development":{"view":true,"edit":true,"approve":false},"testing":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"deployment":{"view":true,"edit":true,"approve":false},"training":{"view":true,"edit":true,"approve":false},"review":{"view":true,"edit":false,"approve":false},"closure":{"view":true,"edit":false,"approve":false}}', false, 'engineer', 3, CURRENT_TIMESTAMP),
  ('rrole_devHead', 'RELEASE', 'devHead', 'Development lead', 'Leads the team that builds the release.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"development":{"view":true,"edit":true,"approve":true},"testing":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"deployment":{"view":true,"edit":false,"approve":false},"training":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"closure":{"view":true,"edit":false,"approve":false}}', false, 'devHead', 4, CURRENT_TIMESTAMP),
  ('rrole_qaManager', 'RELEASE', 'qaManager', 'QA manager', 'Leads the testing of the release.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"development":{"view":true,"edit":false,"approve":false},"testing":{"view":true,"edit":true,"approve":true},"uat":{"view":true,"edit":false,"approve":false},"deployment":{"view":true,"edit":false,"approve":false},"training":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"closure":{"view":true,"edit":false,"approve":false}}', false, 'qaManager', 5, CURRENT_TIMESTAMP),
  ('rrole_uatOwner', 'RELEASE', 'uatOwner', 'UAT owner', 'Runs the user acceptance tests.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"development":{"view":true,"edit":false,"approve":false},"testing":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":true,"approve":true},"deployment":{"view":true,"edit":false,"approve":false},"training":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":false,"approve":false},"closure":{"view":true,"edit":false,"approve":false}}', false, 'uatOwner', 6, CURRENT_TIMESTAMP),
  ('rrole_reviewer', 'RELEASE', 'reviewer', 'Reviewer', 'Reviews how the release went.', 'TECHNICIANS', '{"submission":{"view":true,"edit":false,"approve":false},"planning":{"view":true,"edit":false,"approve":false},"development":{"view":true,"edit":false,"approve":false},"testing":{"view":true,"edit":false,"approve":false},"uat":{"view":true,"edit":false,"approve":false},"deployment":{"view":true,"edit":false,"approve":false},"training":{"view":true,"edit":false,"approve":false},"review":{"view":true,"edit":true,"approve":true},"closure":{"view":true,"edit":false,"approve":false}}', false, 'reviewer', 7, CURRENT_TIMESTAMP);
