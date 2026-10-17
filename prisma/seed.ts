// Idempotent seed: system roles, default site/hours/holidays, starter groups, first admin.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { SYSTEM_ROLES } from "../src/lib/permissions";
import { seedChanges } from "./seed-changes";
import { seedAssets } from "./seed-assets";
import { seedReleases } from "./seed-releases";
import { seedHelpdesk } from "./seed-helpdesk";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function seedRoles() {
  for (const r of SYSTEM_ROLES) {
    const role = await db.role.upsert({
      where: { name: r.name },
      update: { description: r.description, isSystem: true },
      create: { name: r.name, description: r.description, isSystem: true },
    });
    // System role permissions are owned by code: replace them on every seed.
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({
      data: r.grants.map((g) => ({ roleId: role.id, module: g.module, action: g.action, scope: g.scope })),
    });
  }
}

async function seedOrganisation() {
  const hours = await db.operationalHours.upsert({
    where: { name: "Default operational hours" },
    update: {},
    create: {
      name: "Default operational hours",
      description: "Monday to Friday, 09:00-18:00",
      isDefault: true,
      days: {
        create: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          isWorkingDay: weekday >= 1 && weekday <= 5,
          startMinute: 9 * 60,
          endMinute: 18 * 60,
        })),
      },
    },
  });

  const holidays = await db.holidayGroup.upsert({
    where: { name: "Default holidays" },
    update: {},
    create: { name: "Default holidays", description: "Holidays for all sites", isDefault: true },
  });

  const site = await db.site.upsert({
    where: { name: "Head Office" },
    update: {},
    create: {
      name: "Head Office",
      timeZone: "Asia/Kolkata",
      operationalHoursId: hours.id,
      holidayGroupId: holidays.id,
    },
  });

  for (const name of ["IT", "Finance", "Human Resources", "Operations"]) {
    await db.department.upsert({
      where: { name_siteId: { name, siteId: site.id } },
      update: {},
      create: { name, siteId: site.id },
    });
  }

  for (const [name, description] of [
    ["Service Desk", "First line support: triage and quick fixes"],
    ["Hardware", "Desktops, laptops, printers and peripherals"],
    ["Network", "Connectivity, Wi-Fi, VPN and firewall"],
    ["Applications", "Business applications and software"],
  ]) {
    await db.technicianGroup.upsert({
      where: { name_siteId: { name, siteId: site.id } },
      update: {},
      create: { name, description, siteId: site.id },
    });
  }

  return site;
}

async function seedAdmin(siteId: string) {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set: skipping admin user.");
    return;
  }
  if (password.length < 12) throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters.");

  const adminRole = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin ${email} already exists: leaving the password unchanged.`);
    return;
  }
  await db.user.create({
    data: {
      email,
      name: "Administrator",
      userType: "TECHNICIAN",
      passwordHash: await bcrypt.hash(password, 12),
      siteId,
      roles: { create: { roleId: adminRole.id } },
    },
  });
  console.log(`Created admin ${email}.`);
}

async function main() {
  await seedRoles();
  const site = await seedOrganisation();
  await seedAdmin(site.id);
  await seedHelpdesk(db);
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const admin = email ? await db.user.findUnique({ where: { email }, select: { id: true } }) : null;
  await seedChanges(db, admin?.id ?? null);
  await seedReleases(db);
  await seedAssets(db);
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
