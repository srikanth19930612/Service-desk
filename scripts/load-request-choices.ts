// Loads request choices from a CSV file: categories, sub categories, items (issue types and
// requested services) and makes, and sets up the portal's form for them (Phase 490).
// Running it again changes nothing that is there: see src/lib/requests/category-load.ts.
//
//   npx tsx scripts/load-request-choices.ts choices.csv                 what would change (changes nothing)
//   npx tsx scripts/load-request-choices.ts choices.csv --form --apply  load it and set up the portal form
//
// Options:
//   --form              add the form's additional fields and set up the default templates' portal forms
//   --impact-urgency    also load the file's impact, urgency and priority rows
//   --switch-off-others switch off the values the file does not have (requests that have them keep them)
//   --apply             make the changes; without it they are only listed
//
// On the server, from /opt/servicedesk (the image has no scripts/ folder; keep the file out of the code folder):
//   docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm \
//     -v "$PWD/scripts/load-request-choices.ts:/app/load-request-choices.ts:ro" -v "/path/to/choices.csv:/tmp/choices.csv:ro" \
//     migrate node_modules/.bin/tsx load-request-choices.ts /tmp/choices.csv --form
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { loadChoices, readChoiceFile } from "@/lib/requests/category-load";

const FLAGS = ["--form", "--impact-urgency", "--switch-off-others", "--apply"];

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a.startsWith("--") && !FLAGS.includes(a));
  const files = args.filter((a) => !a.startsWith("--"));
  if (unknown.length || files.length !== 1) throw new Error(`Give one CSV file and any of ${FLAGS.join(", ")}.${unknown.length ? ` Not known: ${unknown.join(", ")}.` : ""}`);
  const { rows, problems } = readChoiceFile(await readFile(files[0], "utf8"));
  if (problems.length) throw new Error(`${problems.join("\n")}\nNothing was changed.`);
  if (!rows.length) throw new Error("The file has no rows. Nothing was changed.");
  const apply = args.includes("--apply");
  const report = await loadChoices(rows, { apply, form: args.includes("--form"), impactUrgency: args.includes("--impact-urgency"), switchOffOthers: args.includes("--switch-off-others") });
  const added = Object.entries(report.added).filter(([, n]) => n);
  console.log(`${rows.length} rows read. ${report.kept} values were there already.`);
  console.log(added.length ? `${apply ? "Added" : "Would add"}: ${added.map(([what, n]) => `${what} ${n}`).join(", ")}.` : "Nothing to add.");
  for (const [what, names] of Object.entries(report.switchedOff)) console.log(`${apply ? "Switched off" : "Would switch off"} (${what}): ${names.join(", ")}.`);
  for (const note of report.notes) console.log(`Note: ${note}`);
  if (!apply) console.log("Nothing was changed. Add --apply to make these changes.");
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
