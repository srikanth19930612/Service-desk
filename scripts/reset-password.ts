// Sets a new password for one account from the server, for when nobody can sign in to reset it
// (for example the only administrator forgot theirs before outgoing mail was set up).
// The password is typed at a hidden prompt: it never appears on screen, in shell history or in a file.
// Does what the emailed reset link does: clears lockouts and failed sign-ins, signs the account out
// everywhere and writes an audit entry. Two-factor sign-in, if on, stays on.
//
// On the server, from /opt/servicedesk:
//   docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm \
//     -v "$PWD/scripts/reset-password.ts:/app/reset-password.ts:ro" \
//     (the image has no scripts/ folder; on a new database run the seed first, it creates the roles)
//     migrate node_modules/.bin/tsx reset-password.ts someone@example.com
import { audit } from "@/lib/audit";
import { hashPassword, PasswordSchema } from "@/lib/auth/password";
import { mailPasswordChanged } from "@/lib/auth/owner-mail";
import { revokeResetLinks } from "@/lib/auth/reset-tokens";
import { clearAccountFailures, clearCodeFailures } from "@/lib/auth/throttle";
import { db } from "@/lib/db";

function askHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error("Run this in an interactive terminal so the password can be typed hidden."));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    let value = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    function onData(chunk: string) {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (c === "\u0003") {
          cleanup();
          reject(new Error("Cancelled. Nothing was changed."));
          return;
        }
        if (c === "\u007f" || c === "\b") value = value.slice(0, -1);
        else if (c >= " ") value += c;
      }
    }
    stdin.on("data", onData);
  });
}

function askVisible(question: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    process.stdin.setEncoding("utf8");
    process.stdin.resume();
    process.stdin.once("data", (chunk: string) => {
      process.stdin.pause();
      resolve(chunk.trim().toLowerCase());
    });
  });
}

async function askNewPassword() {
  console.log("Rules: at least 12 characters, with at least one letter and one number. Typing stays hidden.");
  const password = await askHidden("New password: ");
  const checked = PasswordSchema.safeParse(password);
  if (!checked.success) throw new Error(`${checked.error.issues[0]?.message ?? "Password not accepted."} Nothing was changed.`);
  if ((await askHidden("Type it again: ")) !== password) throw new Error("The two passwords do not match. Nothing was changed.");
  return password;
}

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Give the account's email address, e.g. reset-password.ts someone@example.com");

  // An exact match first; then one stored with stray quotes, spaces or capitals around the address.
  const user =
    (await db.user.findUnique({ where: { email }, select: { id: true, name: true, email: true } })) ??
    (await db.user.findFirst({
      where: { email: { contains: email, mode: "insensitive" } },
      select: { id: true, name: true, email: true },
    }));

  if (!user) {
    // No such account: offer to create it as an Administrator, the way the first-run seed does.
    console.log(`There is no account with the email ${email}.`);
    if ((await askVisible("Create it now as an Administrator? Type yes to create, anything else to stop: ")) !== "yes") {
      throw new Error("Stopped. Nothing was changed.");
    }
    const password = await askNewPassword();
    const [adminRole, site] = await Promise.all([
      db.role.findUniqueOrThrow({ where: { name: "Administrator" } }),
      db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }),
    ]);
    const passwordHash = await hashPassword(password);
    await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name: "Administrator",
          userType: "TECHNICIAN",
          passwordHash,
          siteId: site?.id ?? null,
          roles: { create: { roleId: adminRole.id } },
        },
      });
      await audit(
        { actorType: "system", action: "create", entityType: "User", entityId: created.id, changes: { via: "server script", role: "Administrator" } },
        tx,
      );
    });
    console.log(`ADMINISTRATOR CREATED. Sign in as ${email} with the password you just typed.`);
    return;
  }

  if (user.email !== email) console.log(`Found the account stored as ${JSON.stringify(user.email)}.`);
  console.log(`Setting a new password for ${user.name} <${user.email}>.`);
  const password = await askNewPassword();

  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } });
    await tx.session.deleteMany({ where: { userId: user.id } });
    // SEC-28: links mailed earlier would otherwise set a password over this one.
    await revokeResetLinks(user.id, tx);
    await audit(
      { actorType: "system", action: "password.reset", entityType: "User", entityId: user.id, changes: { via: "server script" } },
      tx,
    );
  });
  await clearAccountFailures(user.id);
  // SEC-30: an administrator's new password lifts a hold on two-factor codes too.
  await clearCodeFailures(user.id);
  // SEC-29: the owner hears of every new password (queued; the worker sends it).
  await mailPasswordChanged(user.id, "set by an administrator on the server");
  console.log("PASSWORD CHANGED. Sign in with the new password; any open sessions were signed out.");
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
