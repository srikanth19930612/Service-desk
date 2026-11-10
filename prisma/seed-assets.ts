// Default asset and CMDB configuration. Idempotent: existing rows are kept as edited.
import type { PrismaClient } from "../src/generated/prisma/client";

export async function seedAssets(db: PrismaClient) {
  // Our own wording; the service relies on the system keys.
  const states = [
    { systemKey: "in_store", name: "In store", description: "Available, not given to anyone", color: "#2563eb" },
    { systemKey: "in_use", name: "In use", description: "Assigned to a person or place", color: "#16a34a" },
    { systemKey: "in_repair", name: "In repair", description: "Away for fixing", color: "#d97706" },
    { systemKey: "expired", name: "Expired", description: "Past its lease or support date", color: "#94a3b8" },
    { systemKey: "disposed", name: "Disposed", description: "Sold, recycled or written off", color: "#475569" },
  ];
  for (const [i, s] of states.entries()) await db.assetState.upsert({ where: { systemKey: s.systemKey }, update: {}, create: { ...s, sortOrder: i } });

  const types = [
    { name: "Laptop", kind: "IT" as const, description: "Portable computers" },
    { name: "Desktop", kind: "IT" as const, description: "Fixed workstations" },
    { name: "Server", kind: "IT" as const, description: "Physical or virtual servers" },
    { name: "Monitor", kind: "IT" as const, description: "Displays" },
    { name: "Mobile phone", kind: "IT" as const, description: "Company phones" },
    { name: "Network device", kind: "IT" as const, description: "Switches, routers, firewalls, access points" },
    { name: "Printer", kind: "IT" as const, description: "Printers and scanners" },
    { name: "Furniture", kind: "NON_IT" as const, description: "Desks, chairs, cabinets" },
    { name: "Memory module", kind: "COMPONENT" as const, description: "RAM fitted inside a computer" },
    { name: "Disk", kind: "COMPONENT" as const, description: "Drives fitted inside a computer" },
  ];
  const typeIds: Record<string, string> = {};
  for (const t of types) typeIds[t.name] = (await db.productType.upsert({ where: { name: t.name }, update: {}, create: t })).id;

  const products = [
    { name: "Standard business laptop 14-inch", type: "Laptop", manufacturer: "Generic", cost: "950.00" },
    { name: "Developer laptop 16-inch", type: "Laptop", manufacturer: "Generic", cost: "1800.00" },
    { name: "Office desktop", type: "Desktop", manufacturer: "Generic", cost: "700.00" },
    { name: "Rack server 2U", type: "Server", manufacturer: "Generic", cost: "6500.00" },
    { name: "27-inch monitor", type: "Monitor", manufacturer: "Generic", cost: "280.00" },
    { name: "Company smartphone", type: "Mobile phone", manufacturer: "Generic", cost: "450.00" },
    { name: "48-port access switch", type: "Network device", manufacturer: "Generic", cost: "2200.00" },
    { name: "Office desk", type: "Furniture", manufacturer: "Generic", cost: "250.00" },
    { name: "16 GB memory module", type: "Memory module", manufacturer: "Generic", cost: "60.00" },
  ];
  // Manufacturers are a lookup; the sample products all come from a placeholder maker.
  const makerIds: Record<string, string> = {};
  const makerId = async (name: string) =>
    (makerIds[name] ??= (await db.manufacturer.upsert({ where: { name }, update: {}, create: { name, description: name === "Generic" ? "Placeholder until real makers are added" : null } })).id);
  for (const p of products) {
    await db.product.upsert({
      where: { name: p.name },
      update: {},
      create: { name: p.name, productTypeId: typeIds[p.type], manufacturerId: await makerId(p.manufacturer), cost: p.cost },
    });
  }
  await db.vendor.upsert({ where: { name: "Default supplier" }, update: {}, create: { name: "Default supplier", description: "Rename or replace with your suppliers" } });

  const categoryIds: Record<string, string> = {};
  for (const [i, c] of [
    { name: "Office suite", description: "Documents, spreadsheets, presentations and mail" },
    { name: "Operating system", description: "Desktop and server operating systems" },
    { name: "Database", description: "Database servers and tools" },
    { name: "Development", description: "Editors, compilers and build tools" },
    { name: "Security", description: "Endpoint protection, encryption and VPN clients" },
    { name: "Utilities", description: "Readers, archivers and other small tools" },
    { name: "Remote access", description: "Remote support and desktop sharing" },
    { name: "Other", description: "Everything else" },
  ].entries()) {
    categoryIds[c.name] = (await db.softwareCategory.upsert({ where: { name: c.name }, update: {}, create: { ...c, sortOrder: i } })).id;
  }
  for (const s of [
    { name: "Office suite", manufacturer: "Generic", type: "LICENSED" as const, category: "Office suite" },
    { name: "PDF reader", manufacturer: "Generic", type: "FREEWARE" as const, category: "Utilities" },
    { name: "Remote support tool", manufacturer: "Generic", type: "LICENSED" as const, category: "Remote access" },
  ]) {
    await db.software.upsert({
      where: { name: s.name },
      update: {},
      create: { name: s.name, type: s.type, manufacturerId: await makerId(s.manufacturer), categoryId: categoryIds[s.category] },
    });
  }

  // Operations lookups.
  for (const [i, c] of [
    { name: "Support and maintenance", description: "Help and fixes from a supplier" },
    { name: "Lease", description: "Equipment you rent rather than own" },
    { name: "Software subscription", description: "Software paid for by period" },
    { name: "Service", description: "Work done for you, such as cleaning or security" },
  ].entries()) {
    await db.contractType.upsert({ where: { name: c.name }, update: {}, create: { ...c, sortOrder: i } });
  }
  for (const [i, c] of [{ name: "IT operations" }, { name: "Facilities" }, { name: "Projects" }].entries()) {
    await db.costCenter.upsert({ where: { name: c.name }, update: {}, create: { ...c, sortOrder: i } });
  }
  for (const [i, c] of [
    { name: "6100 Hardware", description: "Computers and devices" },
    { name: "6200 Software", description: "Licences and subscriptions" },
    { name: "6300 Services", description: "Outside work" },
  ].entries()) {
    await db.glCode.upsert({ where: { name: c.name }, update: {}, create: { ...c, sortOrder: i } });
  }

  // CMDB: a small type tree and the common relationship types.
  const root = await db.ciType.upsert({ where: { name: "Infrastructure" }, update: {}, create: { name: "Infrastructure", description: "Things services run on" } });
  for (const name of ["Server", "Network device", "Database", "Storage"]) {
    await db.ciType.upsert({ where: { name: `${name} CI` }, update: {}, create: { name: `${name} CI`, parentId: root.id } });
  }
  const svc = await db.ciType.upsert({ where: { name: "Service" }, update: {}, create: { name: "Service", description: "What people use" } });
  for (const name of ["Business service", "Application"]) {
    await db.ciType.upsert({ where: { name }, update: {}, create: { name, parentId: svc.id } });
  }
  for (const r of [
    { name: "depends on", inverseName: "is needed by", description: "The source stops working without the target", impactsSource: true },
    { name: "runs on", inverseName: "hosts", description: "Software or a service running on a machine", impactsSource: true },
    { name: "connects to", inverseName: "is connected from", description: "A network link", impactsSource: true },
    { name: "supplies", inverseName: "is supplied by", description: "The source provides something the target needs, such as power or a data feed", impactsSource: false },
  ]) {
    await db.relationshipType.upsert({ where: { name: r.name }, update: {}, create: r });
  }
}
