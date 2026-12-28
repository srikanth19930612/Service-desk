// CSV import of requesters and technicians (go-live data load). Every row is checked first and
// nothing is written unless all rows are fine; then all rows are written in one transaction.
// People are matched by email: existing ones change only the cells that are filled in, so a
// file with a few columns never clears the rest. Passwords are never imported; new people can
// be sent the usual invitation link.
import { audit } from "@/lib/audit";
import { sendPasswordLink } from "@/lib/auth/reset";
import { csvRecords, CsvError } from "@/lib/assets/csv";
import { db } from "@/lib/db";
import { customerIdForEmail } from "@/lib/customers/service";

export const USER_IMPORT_COLUMNS = ["name", "email", "type", "first name", "last name", "phone", "mobile", "job title", "employee id", "department", "site", "roles", "groups"] as const;
export const MAX_USER_ROWS = 5000;

export type UserImportRow = {
  line: number;
  email: string;
  name: string;
  existingId: string | null;
  data: {
    name?: string;
    userType?: "REQUESTER" | "TECHNICIAN";
    firstName?: string;
    lastName?: string;
    phone?: string;
    mobile?: string;
    jobTitle?: string;
    employeeId?: string;
    departmentId?: string;
    siteId?: string;
  };
  /** Role ids to set (technicians), or null to leave them. */
  roleIds: string[] | null;
  /** Technician group ids to set, or null to leave them. */
  groupIds: string[] | null;
  errors: string[];
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const list = (v: string) => [...new Set(v.split(/[;|]/).map((x) => x.trim()).filter(Boolean))];

export async function validateUserImport(text: string): Promise<{ rows: UserImportRow[]; error?: string }> {
  let parsed;
  try {
    parsed = csvRecords(text, MAX_USER_ROWS);
  } catch (err) {
    if (err instanceof CsvError) return { rows: [], error: err.message };
    throw err;
  }
  if (!parsed.headers.includes("email")) return { rows: [], error: 'The first line must name the columns, including "email".' };
  if (!parsed.records.length) return { rows: [], error: "The file has no rows." };

  const emails = parsed.records.map((r) => (r.email ?? "").toLowerCase());
  const [existing, sites, departments, roles, groups, requesterRole] = await Promise.all([
    db.user.findMany({ where: { email: { in: emails.filter(Boolean) } }, select: { id: true, email: true, userType: true } }),
    db.site.findMany({ select: { id: true, name: true } }),
    db.department.findMany({ select: { id: true, name: true } }),
    db.role.findMany({ select: { id: true, name: true } }),
    db.technicianGroup.findMany({ select: { id: true, name: true } }),
    db.role.findUnique({ where: { name: "Requester" }, select: { id: true } }),
  ]);
  const byName = <T extends { id: string; name: string }>(rows: T[], name: string) => rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  const seen = new Map<string, number>();

  const rows = parsed.records.map((r, i): UserImportRow => {
    const line = i + 2;
    const errors: string[] = [];
    const email = (r.email ?? "").toLowerCase();
    const current = existing.find((u) => u.email === email);
    const row: UserImportRow = { line, email, name: r.name ?? "", existingId: current?.id ?? null, data: {}, roleIds: null, groupIds: null, errors };
    if (!EMAIL.test(email)) errors.push("Enter a valid email address.");
    else if (seen.has(email)) errors.push(`The same email is on line ${seen.get(email)}.`);
    else seen.set(email, line);
    if (r.name) row.data.name = r.name.slice(0, 200);
    else if (!current) errors.push("A new person needs a name.");

    const type = (r.type ?? "").toLowerCase();
    if (type) {
      if (type === "requester" || type === "technician") row.data.userType = type === "technician" ? "TECHNICIAN" : "REQUESTER";
      else errors.push('Type must be "requester" or "technician".');
    }
    const userType = row.data.userType ?? current?.userType ?? "REQUESTER";
    for (const [col, key, max] of [
      ["firstname", "firstName", 100],
      ["lastname", "lastName", 100],
      ["phone", "phone", 50],
      ["mobile", "mobile", 50],
      ["jobtitle", "jobTitle", 100],
      ["employeeid", "employeeId", 50],
    ] as const) {
      const v = r[col];
      if (v) row.data[key] = v.slice(0, max);
    }
    if (r.site) {
      const s = byName(sites, r.site);
      if (s) row.data.siteId = s.id;
      else errors.push(`No site called "${r.site}".`);
    }
    if (r.department) {
      const d = byName(departments, r.department);
      if (d) row.data.departmentId = d.id;
      else errors.push(`No department called "${r.department}".`);
    }

    if (userType === "REQUESTER") {
      // Requesters always have the Requester role; set it when they are new or change type.
      if (!current || current.userType !== "REQUESTER") row.roleIds = requesterRole ? [requesterRole.id] : [];
      if (r.roles) errors.push("Roles are for technicians only.");
      if (r.groups) errors.push("Groups are for technicians only.");
    } else {
      if (r.roles) {
        const found = list(r.roles).map((n) => ({ n, role: byName(roles, n) }));
        for (const f of found) if (!f.role) errors.push(`No role called "${f.n}".`);
        if (found.some((f) => f.role?.name === "Requester")) errors.push("Technicians need a technician role, not Requester.");
        row.roleIds = found.flatMap((f) => (f.role ? [f.role.id] : []));
      } else if (!current || current.userType !== "TECHNICIAN") {
        errors.push("A technician needs at least one role (roles column, separated by ;).");
      }
      if (r.groups) {
        const found = list(r.groups).map((n) => ({ n, group: byName(groups, n) }));
        for (const f of found) if (!f.group) errors.push(`No technician group called "${f.n}".`);
        row.groupIds = found.flatMap((f) => (f.group ? [f.group.id] : []));
      }
    }
    return row;
  });
  return { rows };
}

/** Writes every row (all or nothing). Returns how many people were added and updated. */
export async function applyUserImport(rows: UserImportRow[], actorId: string, options: { invite: boolean }) {
  if (rows.some((r) => r.errors.length)) throw new Error("Fix the rows with problems first.");
  return db.$transaction(
    async (tx) => {
      let created = 0;
      let updated = 0;
      for (const r of rows) {
        const user = r.existingId
          ? await tx.user.update({ where: { id: r.existingId }, data: r.data })
          : await tx.user.create({
              data: {
                ...r.data,
                name: r.data.name ?? r.email,
                email: r.email,
                isActive: true,
                loginEnabled: true,
                // Phase 421: a new requester from a customer's mail domain belongs to that customer.
                ...((r.data as { userType?: string }).userType === "TECHNICIAN" ? {} : { customerId: await customerIdForEmail(tx, r.email) }),
              },
            });
        if (r.existingId) updated++;
        else created++;
        if (r.roleIds) {
          await tx.userRole.deleteMany({ where: { userId: user.id } });
          await tx.userRole.createMany({ data: r.roleIds.map((roleId) => ({ userId: user.id, roleId })) });
        }
        if (user.userType === "REQUESTER") {
          await tx.technicianGroupMember.deleteMany({ where: { userId: user.id } });
          await tx.passwordAccess.deleteMany({ where: { userId: user.id } });
        } else if (r.groupIds) {
          await tx.technicianGroupMember.deleteMany({ where: { userId: user.id } });
          await tx.technicianGroupMember.createMany({ data: r.groupIds.map((groupId) => ({ userId: user.id, groupId })) });
        }
        if (!r.existingId && options.invite) await sendPasswordLink(user, "invite", tx);
      }
      await audit({ actorId, action: "import", entityType: "User", changes: { created, updated, invited: options.invite } }, tx);
      return { created, updated };
    },
    { timeout: 120_000 },
  );
}
