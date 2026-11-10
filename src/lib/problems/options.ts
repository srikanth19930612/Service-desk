// Option lists for problem forms.
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";

export type ProblemOptions = Awaited<ReturnType<typeof loadProblemOptions>>;

export async function loadProblemOptions() {
  const [base, closureCodes] = await Promise.all([
    loadRequestOptions(),
    db.problemClosureCode.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  return { ...base, problemClosureCode: closureCodes.map((c) => ({ value: c.id, label: c.name })) };
}
