// Ends the guide captures: the four doc accounts lose their password and sign-in (Asha Thomas,
// created by setup.ts, is turned off), and the password file is deleted. The sample data stays;
// Setup > "Remove sample data" takes it out.
//   npx tsx docs/guides/capture/teardown.ts
import "dotenv/config";
import { existsSync, rmSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../src/generated/prisma/client";
import { DOC_ACCOUNTS, ENV_FILE } from "./setup-accounts";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  for (const [key, a] of Object.entries(DOC_ACCOUNTS)) {
    await db.user.updateMany({ where: { email: a.email }, data: { passwordHash: null, loginEnabled: false, ...(key === "admin" ? { isActive: false } : {}) } });
  }
  await db.session.deleteMany({ where: { user: { email: { in: Object.values(DOC_ACCOUNTS).map((a) => a.email) } } } });
  if (existsSync(ENV_FILE)) rmSync(ENV_FILE);
  console.log("[docs] doc accounts signed out");
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
