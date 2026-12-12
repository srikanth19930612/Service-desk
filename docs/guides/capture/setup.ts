// Prepares the dev database for the guide captures (docs/guides/capture/playwright.config.ts):
// loads the fictional sample data if it is not loaded, and gives four sample people a sign-in with
// a random password, written to a file outside the project (never printed):
//   admin      Asha Thomas   (IT manager, Administrator role; created here)
//   tech       Priya Nair    (Service desk analyst, Technician, group Service Desk)
//   requester  Meera Iyer    (HR partner, requester)
//   approver   Suresh Babu   (Sales manager, requester; approves requests of his team)
// Running it again keeps the passwords when the file is still there. teardown.ts signs them out.
//   npx tsx docs/guides/capture/setup.ts
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../src/generated/prisma/client";
import { DOC_ACCOUNTS, ENV_FILE } from "./setup-accounts";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

function readEnvFile(): Record<string, string> {
  if (!existsSync(ENV_FILE)) return {};
  return Object.fromEntries(
    readFileSync(ENV_FILE, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
}

async function main() {
  const sample = await db.setting.findUnique({ where: { key: "sampleData" } });
  if (!(sample?.value as { loadedAt?: string } | null)?.loadedAt) {
    console.log("[docs] loading the sample data");
    execFileSync("npx", ["tsx", "prisma/seed-sample.ts"], { stdio: "inherit", shell: true });
  }

  const kept = readEnvFile();
  const passwords: Record<string, string> = {};
  for (const a of Object.values(DOC_ACCOUNTS)) passwords[a.env] = kept[a.env] || `Doc-${randomBytes(12).toString("base64url")}1a`;

  const adminRole = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const it = await db.department.findFirst({ where: { name: "IT" } });
  const deskGroup = await db.technicianGroup.findFirst({ where: { name: "Service Desk" } });
  const admin = await db.user.upsert({
    where: { email: DOC_ACCOUNTS.admin.email },
    create: { email: DOC_ACCOUNTS.admin.email, name: DOC_ACCOUNTS.admin.name, jobTitle: "IT manager", userType: "TECHNICIAN", departmentId: it?.id ?? null, roles: { create: { roleId: adminRole.id } } },
    update: { isActive: true, loginEnabled: true },
  });
  if (deskGroup && !(await db.technicianGroupMember.findFirst({ where: { groupId: deskGroup.id, userId: admin.id } }))) {
    await db.technicianGroupMember.create({ data: { groupId: deskGroup.id, userId: admin.id } });
  }

  for (const a of Object.values(DOC_ACCOUNTS)) {
    const user = await db.user.findUnique({ where: { email: a.email } });
    if (!user) throw new Error(`${a.name} is not in the sample data: load it with npm run db:seed:sample`);
    await db.user.update({ where: { id: user.id }, data: { isActive: true, loginEnabled: true, passwordHash: await bcrypt.hash(passwords[a.env], 10) } });
  }

  const lines = ["# Doc capture accounts (docs/guides/capture/setup.ts). Test passwords for the dev database only.", ...Object.entries(passwords).map(([k, v]) => `${k}=${v}`)];
  writeFileSync(ENV_FILE, lines.join("\n") + "\n", { mode: 0o600 });
  console.log(`[docs] ${Object.keys(DOC_ACCOUNTS).length} accounts ready; passwords in ${ENV_FILE}`);
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
