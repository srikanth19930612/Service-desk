-- Phase 186: a project template's own rules and members, as in the reference. A project made from
-- the template copies the rules and adds the members in their roles. New column and table only;
-- no rows change (every existing template keeps all rules off and has no members).
ALTER TABLE "ProjectTemplate" ADD COLUMN "settings" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "ProjectTemplateMember" (
    "templateId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,

    CONSTRAINT "ProjectTemplateMember_pkey" PRIMARY KEY ("templateId","userId")
);

CREATE INDEX "ProjectTemplateMember_userId_idx" ON "ProjectTemplateMember"("userId");
CREATE INDEX "ProjectTemplateMember_roleId_idx" ON "ProjectTemplateMember"("roleId");

-- Members go with their template or their account; a role in use cannot be deleted (Setup says so).
ALTER TABLE "ProjectTemplateMember" ADD CONSTRAINT "ProjectTemplateMember_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProjectTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectTemplateMember" ADD CONSTRAINT "ProjectTemplateMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectTemplateMember" ADD CONSTRAINT "ProjectTemplateMember_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "ProjectRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
