// SEC-34: the db-role service of docker-compose.prod.yml, run before the migrations at every start:
//   tsx src/lib/db-role/cli.ts
// Needs DATABASE_URL (the app's role) and POSTGRES_PASSWORD (the superuser's, which the app never gets).
import { appRoleTarget, DB_SUPERUSER, prepareAppRole } from "./app-role";

/** A lock held by running work (a deadlock, or the lock timeout): the app may be in use during an upgrade. */
const BUSY = new Set(["40P01", "55P03"]);

async function main() {
  const target = appRoleTarget(process.env);
  for (let attempt = 1; ; attempt++) {
    try {
      const { created, handedOver } = await prepareAppRole(target, { user: DB_SUPERUSER, password: process.env.POSTGRES_PASSWORD! });
      console.log(`[db-role] ${target.role} ${created ? "created" : "is up to date"}; ${handedOver ? `${handedOver} objects handed over to it` : "it owns the whole database"}`);
      return;
    } catch (e) {
      if (attempt >= 5 || !BUSY.has((e as { code?: string }).code ?? "")) throw e;
      console.log("[db-role] the database is busy; trying again");
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

main().catch((e) => {
  const code = (e as { code?: string }).code;
  console.error(`[db-role] ${code === "28P01" ? `POSTGRES_PASSWORD is not the password of the database superuser "${DB_SUPERUSER}".` : e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
});
