// Phase 168: run by scripts/restore-drill.sh inside the drill's throwaway copy:
//   tsx src/lib/drill/cli.ts report   the drill's report (Markdown)
//   tsx src/lib/drill/cli.ts record   the INSERT that records the drill (for psql on the live desk)
// The script's step timings come in DRILL_STEPS. Ends with code 1 when the drill failed.
import { db } from "@/lib/db";
import { drillFacts } from "./check";
import { drillRecordSql, drillReport, drillVerdict, parseDrillSteps } from "./verdict";

async function main() {
  const mode = process.argv[2];
  if (mode !== "report" && mode !== "record") throw new Error("Usage: tsx src/lib/drill/cli.ts report | record");
  const steps = parseDrillSteps(process.env.DRILL_STEPS);
  const facts = await drillFacts();
  const verdict = drillVerdict(facts, steps);
  process.stdout.write(mode === "report" ? drillReport(facts, steps, verdict, new Date()) : drillRecordSql(facts, steps, verdict));
  process.exitCode = verdict.ok ? 0 : 1;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 2;
  })
  .finally(() => db.$disconnect().catch(() => {}));
