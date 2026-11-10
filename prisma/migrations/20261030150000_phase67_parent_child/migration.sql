-- Links become child -> parent, one level. Older flat links that do not fit are dropped:
-- a request linked to itself, every link but the oldest from the same request, and links
-- to a request that is itself a child.
DELETE FROM "RequestLink" WHERE "fromId" = "toId";
DELETE FROM "RequestLink" a USING "RequestLink" b
  WHERE a."fromId" = b."fromId" AND (a."createdAt", a."toId") > (b."createdAt", b."toId");
DELETE FROM "RequestLink" WHERE "toId" IN (SELECT "fromId" FROM "RequestLink");

-- CreateIndex
CREATE UNIQUE INDEX "RequestLink_fromId_key" ON "RequestLink"("fromId");


-- A request is never its own parent.
ALTER TABLE "RequestLink" ADD CONSTRAINT "RequestLink_not_self" CHECK ("fromId" <> "toId");
