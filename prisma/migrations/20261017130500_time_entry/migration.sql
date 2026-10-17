-- "WorkLog" clashed with "Worklog" on case-insensitive file systems; rename it.
ALTER TABLE "WorkLog" RENAME TO "TimeEntry";
ALTER TABLE "TimeEntry" RENAME CONSTRAINT "WorkLog_pkey" TO "TimeEntry_pkey";
ALTER TABLE "TimeEntry" RENAME CONSTRAINT "WorkLog_problemId_fkey" TO "TimeEntry_problemId_fkey";
ALTER TABLE "TimeEntry" RENAME CONSTRAINT "WorkLog_technicianId_fkey" TO "TimeEntry_technicianId_fkey";
ALTER TABLE "TimeEntry" RENAME CONSTRAINT "WorkLog_typeId_fkey" TO "TimeEntry_typeId_fkey";
ALTER TABLE "TimeEntry" RENAME CONSTRAINT "WorkLog_one_owner" TO "TimeEntry_one_owner";
ALTER INDEX "WorkLog_problemId_idx" RENAME TO "TimeEntry_problemId_idx";
