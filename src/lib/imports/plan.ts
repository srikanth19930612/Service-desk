// Phase 460: what an import that may leave rows out says before anything is written. Shared by the
// wizard and the imports of customers and of service contracts.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export type RowState = "ADD" | "UPDATE" | "SAME" | "SKIP";
export type WizardRow = {
  line: number;
  label: string;
  existing: boolean;
  /** What must be put right before anything is imported. */
  errors: string[];
  apply: (tx: Prisma.TransactionClient) => Promise<void>;
  /** For the imports that plan row by row: SAME and SKIP write nothing. */
  state?: RowState;
  /** What changes, or why the row is left out. */
  note?: string;
};

export type PlannedImport = {
  rows: WizardRow[];
  error?: string;
  /** The sheet read, of a workbook. */
  sheet?: string | null;
  /** Headings nothing was read from. */
  unread?: string[];
  /** What the import comes to, in words. */
  summary?: string[];
};

/** Something changed between the check and the import: everything is taken back, and the person is told what. */
export class ImportStop extends Error {}

/** Finds an active technician by mail address or by full name; two of the same name are nobody. */
export async function technicianFinder(): Promise<(written: string) => { id: string; name: string } | null> {
  const all = await db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, select: { id: true, name: true, email: true } });
  const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return (written) => {
    const w = key(written);
    const hits = w.includes("@") ? all.filter((u) => u.email.toLowerCase() === w) : all.filter((u) => key(u.name) === w);
    return hits.length === 1 ? { id: hits[0].id, name: hits[0].name } : null;
  };
}
