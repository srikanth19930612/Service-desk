// Previous and next arrows on record pages. Lists are newest first, so "Previous" goes to the
// newer record (the next higher number) and "Next" to the older one (the next lower number).

type NumberQuery<W> = {
  where: { AND: [W, { number: { gt: number } | { lt: number } }] };
  orderBy: { number: "asc" | "desc" };
  select: { number: true };
};

/**
 * The record numbers either side of `number` among the records `where` matches. `find` is a
 * model's findFirst (for example db.problem.findFirst) and `where` the module's view scope
 * plus isDeleted: false (and archivedAt: null for requests).
 */
export async function neighbourNumbers<W>(
  find: (args: NumberQuery<NoInfer<W>>) => PromiseLike<{ number: number } | null>,
  where: W,
  number: number,
): Promise<{ newer: number | null; older: number | null }> {
  const [newer, older] = await Promise.all([
    find({ where: { AND: [where, { number: { gt: number } }] }, orderBy: { number: "asc" }, select: { number: true } }),
    find({ where: { AND: [where, { number: { lt: number } }] }, orderBy: { number: "desc" }, select: { number: true } }),
  ]);
  return { newer: newer?.number ?? null, older: older?.number ?? null };
}
