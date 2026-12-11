-- Phase 369: standard dashboard layouts an administrator sets for everyone, a role or a
-- technician group (Setup > Dashboards).
-- CreateTable
CREATE TABLE "DashboardDefault" (
    "id" TEXT NOT NULL,
    "dashboard" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "roleId" TEXT,
    "groupId" TEXT,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "layout" JSONB NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DashboardDefault_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DashboardDefault_roleId_idx" ON "DashboardDefault"("roleId");

-- CreateIndex
CREATE INDEX "DashboardDefault_groupId_idx" ON "DashboardDefault"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardDefault_dashboard_target_key" ON "DashboardDefault"("dashboard", "target");

-- AddForeignKey
ALTER TABLE "DashboardDefault" ADD CONSTRAINT "DashboardDefault_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DashboardDefault" ADD CONSTRAINT "DashboardDefault_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TechnicianGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DashboardDefault" ADD CONSTRAINT "DashboardDefault_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

