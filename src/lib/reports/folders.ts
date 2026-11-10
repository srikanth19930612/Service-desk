// Folders for a person's own saved reports. Ids come from the browser, so every change checks
// that both the report and the folder belong to the person. Deleting a folder leaves its
// reports unfiled (the foreign key sets them to none).
import * as z from "zod";
import { db } from "@/lib/db";

export class FolderError extends Error {}

const Name = z.string().trim().min(1, { error: "Name the folder." }).max(80);
const MAX_FOLDERS = 50;

export async function createFolder(ownerId: string, rawName: string) {
  const r = Name.safeParse(rawName);
  if (!r.success) throw new FolderError(r.error.issues[0].message);
  if ((await db.reportFolder.count({ where: { ownerId } })) >= MAX_FOLDERS) throw new FolderError(`You can keep up to ${MAX_FOLDERS} folders.`);
  if (await db.reportFolder.findUnique({ where: { ownerId_name: { ownerId, name: r.data } } })) throw new FolderError("You already have a folder with that name.");
  return db.reportFolder.create({ data: { ownerId, name: r.data } });
}

export async function deleteFolder(ownerId: string, id: string) {
  const { count } = await db.reportFolder.deleteMany({ where: { id, ownerId } });
  if (!count) throw new FolderError("That folder is not yours.");
}

/** Files one of the person's reports in one of their folders (or unfiles it with null). */
export async function moveReport(ownerId: string, reportId: string, folderId: string | null) {
  const report = await db.report.findFirst({ where: { id: reportId, ownerId }, select: { id: true } });
  if (!report) throw new FolderError("Only the report's owner can file it.");
  if (folderId && !(await db.reportFolder.findFirst({ where: { id: folderId, ownerId }, select: { id: true } }))) throw new FolderError("That folder is not yours.");
  await db.report.update({ where: { id: report.id }, data: { folderId } });
}
