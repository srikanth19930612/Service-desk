-- CreateEnum
CREATE TYPE "ChecklistInputType" AS ENUM ('NONE', 'TEXT', 'NUMBER', 'RADIO');

-- CreateTable
CREATE TABLE "ChecklistItemDef" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inputType" "ChecklistInputType" NOT NULL DEFAULT 'NONE',
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChecklistItemDef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistTemplateItem" (
    "templateId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ChecklistTemplateItem_pkey" PRIMARY KEY ("templateId","itemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistItemDef_name_key" ON "ChecklistItemDef"("name");

-- CreateIndex
CREATE INDEX "ChecklistTemplateItem_itemId_idx" ON "ChecklistTemplateItem"("itemId");

-- AddForeignKey
ALTER TABLE "ChecklistTemplateItem" ADD CONSTRAINT "ChecklistTemplateItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplateItem" ADD CONSTRAINT "ChecklistTemplateItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItemDef"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Carry the existing checklists over: each distinct line becomes a library item (no input),
-- and each checklist keeps its lines in order (a line repeated in one checklist counts once).
INSERT INTO "ChecklistItemDef" ("id", "name", "updatedAt")
SELECT 'c' || substr(md5(random()::text || clock_timestamp()::text || t.name), 1, 24), t.name, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT left(trim(x), 300) AS name FROM "ChecklistTemplate", unnest("items") AS x WHERE trim(x) <> '') t
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "ChecklistTemplateItem" ("templateId", "itemId", "sortOrder")
SELECT l."templateId", d."id", l.pos
FROM (
  SELECT c."id" AS "templateId", left(trim(x.line), 300) AS name, min(x.pos)::int - 1 AS pos
  FROM "ChecklistTemplate" c, unnest(c."items") WITH ORDINALITY AS x(line, pos)
  WHERE trim(x.line) <> ''
  GROUP BY c."id", left(trim(x.line), 300)
) l
JOIN "ChecklistItemDef" d ON d."name" = l.name
ON CONFLICT DO NOTHING;

-- AlterTable
ALTER TABLE "ChecklistTemplate" DROP COLUMN "items";
