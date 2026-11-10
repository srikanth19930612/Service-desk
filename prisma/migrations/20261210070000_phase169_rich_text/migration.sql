-- Phase 169: rich text. Each formatted field keeps its plain text (read by search, conditions,
-- exports and notification variables) and gains the sanitized HTML the editor saved.

-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "bodyHtml" TEXT;

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "descriptionHtml" TEXT,
ADD COLUMN     "resolutionHtml" TEXT;

-- AlterTable
ALTER TABLE "RequestComment" ADD COLUMN     "bodyHtml" TEXT;

-- AlterTable
ALTER TABLE "Solution" ADD COLUMN     "contentHtml" TEXT;

-- AlterTable
ALTER TABLE "SolutionRevision" ADD COLUMN     "contentHtml" TEXT;

-- A write of the plain text alone (inbound mail, email commands, business rules, imports, any
-- path that does not know the formatting) clears the formatting, so a page never shows an older
-- formatted text in place of a newer plain one. The editor writes both, and so keeps it.
CREATE FUNCTION "rich_text_request_stale"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."description" IS DISTINCT FROM OLD."description" AND NEW."descriptionHtml" IS NOT DISTINCT FROM OLD."descriptionHtml" THEN
    NEW."descriptionHtml" := NULL;
  END IF;
  IF NEW."resolution" IS DISTINCT FROM OLD."resolution" AND NEW."resolutionHtml" IS NOT DISTINCT FROM OLD."resolutionHtml" THEN
    NEW."resolutionHtml" := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rich_text_request_stale" BEFORE UPDATE OF "description", "resolution" ON "Request"
  FOR EACH ROW EXECUTE FUNCTION "rich_text_request_stale"();

CREATE FUNCTION "rich_text_comment_stale"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."body" IS DISTINCT FROM OLD."body" AND NEW."bodyHtml" IS NOT DISTINCT FROM OLD."bodyHtml" THEN
    NEW."bodyHtml" := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rich_text_comment_stale" BEFORE UPDATE OF "body" ON "RequestComment"
  FOR EACH ROW EXECUTE FUNCTION "rich_text_comment_stale"();

CREATE FUNCTION "rich_text_announcement_stale"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."body" IS DISTINCT FROM OLD."body" AND NEW."bodyHtml" IS NOT DISTINCT FROM OLD."bodyHtml" THEN
    NEW."bodyHtml" := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rich_text_announcement_stale" BEFORE UPDATE OF "body" ON "Announcement"
  FOR EACH ROW EXECUTE FUNCTION "rich_text_announcement_stale"();

CREATE FUNCTION "rich_text_solution_stale"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."content" IS DISTINCT FROM OLD."content" AND NEW."contentHtml" IS NOT DISTINCT FROM OLD."contentHtml" THEN
    NEW."contentHtml" := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rich_text_solution_stale" BEFORE UPDATE OF "content" ON "Solution"
  FOR EACH ROW EXECUTE FUNCTION "rich_text_solution_stale"();
CREATE TRIGGER "rich_text_revision_stale" BEFORE UPDATE OF "content" ON "SolutionRevision"
  FOR EACH ROW EXECUTE FUNCTION "rich_text_solution_stale"();
