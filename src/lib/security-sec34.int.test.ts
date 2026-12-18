// SEC-34: the app signed in to PostgreSQL as the superuser, so any SQL flaw, or a backup someone had
// tampered with, could run commands in the database container. The app now has a role of its own that
// owns its database and nothing else. Tried in a scratch database with a scratch role, both removed.
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appRoleTarget, DB_APP_ROLE, prepareAppRole } from "@/lib/db-role/app-role";
import { checkEnvironment } from "@/lib/env-check";

const url = new URL(process.env.DATABASE_URL!);
const server = { host: url.hostname, port: Number(url.port || 5432) };
const superuser = { user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) };
const NAME = `sec34_int_${process.pid}`;
// Characters that would break out of a quoted SQL value or a URL.
const PASSWORD = "p'w\"\\ /%;--é";
const target = { ...server, database: NAME, role: NAME, password: PASSWORD };

const connect = async (user: string, password: string, database: string) => {
  const c = new Client({ ...server, user, password, database });
  await c.connect();
  return c;
};
const asSuperuser = async <T>(database: string, run: (c: Client) => Promise<T>) => {
  const c = await connect(superuser.user, superuser.password, database);
  try {
    return await run(c);
  } finally {
    await c.end();
  }
};
const clear = () =>
  asSuperuser("postgres", async (c) => {
    await c.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await c.query(`DROP ROLE IF EXISTS ${NAME}`);
  });

let app: Client;

beforeAll(async () => {
  await clear();
  await asSuperuser("postgres", (c) => c.query(`CREATE DATABASE ${NAME}`));
  // A desk as the superuser left it: every kind of object the app's and the job queue's schemas hold.
  await asSuperuser(NAME, (c) =>
    c.query(`
      CREATE TYPE "Kind" AS ENUM ('A', 'B');
      CREATE TABLE "Thing" (id serial PRIMARY KEY, kind "Kind" NOT NULL DEFAULT 'A', name text);
      CREATE INDEX thing_name ON "Thing" (name);
      CREATE SEQUENCE loose_numbers;
      CREATE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.name := upper(NEW.name); RETURN NEW; END $$;
      CREATE TRIGGER touched BEFORE INSERT ON "Thing" FOR EACH ROW EXECUTE FUNCTION touch();
      CREATE SCHEMA queue;
      CREATE TABLE queue.job (id int, part text) PARTITION BY LIST (part);
      CREATE TABLE queue.job_a PARTITION OF queue.job FOR VALUES IN ('a');
      INSERT INTO "Thing" (name) VALUES ('kept');
    `),
  );
});

afterAll(async () => {
  await app?.end();
  await clear();
});

describe("the app's own database role", () => {
  it("is made once, owns everything in the database, and nothing is left to do the next time", async () => {
    const first = await prepareAppRole(target, superuser);
    expect(first.created).toBe(true);
    expect(first.handedOver).toBeGreaterThan(5);
    expect(await prepareAppRole(target, superuser)).toEqual({ created: false, handedOver: 0 });

    const left = await asSuperuser(NAME, (c) =>
      c.query(
        `SELECT 'relation' AS what, c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ('public', 'queue') AND pg_get_userbyid(c.relowner) <> $1
         UNION ALL SELECT 'type', t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname IN ('public', 'queue') AND pg_get_userbyid(t.typowner) <> $1
         UNION ALL SELECT 'routine', p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'queue') AND pg_get_userbyid(p.proowner) <> $1
         UNION ALL SELECT 'schema', nspname FROM pg_namespace WHERE nspname = 'queue' AND pg_get_userbyid(nspowner) <> $1
         UNION ALL SELECT 'database', datname FROM pg_database WHERE datname = $1 AND pg_get_userbyid(datdba) <> $1`,
        [NAME],
      ),
    );
    expect(left.rows).toEqual([]);
    const { rows } = await asSuperuser("postgres", (c) => c.query("SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = $1", [NAME]));
    expect(rows).toEqual([{ rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolcanlogin: true }]);
  });

  it("can do all the app and its migrations need", async () => {
    app = await connect(NAME, PASSWORD, NAME);
    await app.query(`INSERT INTO "Thing" (name) VALUES ('new')`);
    expect((await app.query(`SELECT name FROM "Thing" ORDER BY id`)).rows.map((r) => r.name)).toEqual(["KEPT", "NEW"]);
    await app.query(`ALTER TYPE "Kind" ADD VALUE 'C'`);
    await app.query(`ALTER TABLE "Thing" ADD COLUMN more int`);
    await app.query("CREATE OR REPLACE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$");
    await app.query("SELECT setval('loose_numbers', 40)");
    await app.query("CREATE TABLE queue.job_b PARTITION OF queue.job FOR VALUES IN ('b')");
    // The job queue is not in a backup: the worker makes its schema again after a restore.
    await app.query("DROP SCHEMA queue CASCADE");
    await app.query("CREATE SCHEMA queue");
  });

  it.each([
    ["run a command in the database container", `COPY (SELECT 1) TO PROGRAM 'true'`],
    ["read a file of the server", "SELECT pg_read_file('PG_VERSION')"],
    ["load a file into a table", `COPY "Thing" (name) FROM '/etc/passwd'`],
    ["change the server's settings", "ALTER SYSTEM SET log_statement = 'none'"],
    ["add a language that is not sandboxed", "CREATE FUNCTION c() RETURNS int LANGUAGE c AS 'libc', 'system'"],
    ["become the superuser", `SET ROLE "${superuser.user}"`],
    ["make itself one", `ALTER ROLE ${NAME} SUPERUSER`],
    ["make another role", "CREATE ROLE sec34_int_other"],
  ])("cannot %s", async (_what, sql) => {
    await expect(app.query(sql)).rejects.toMatchObject({ code: "42501" });
  });

  it("the superuser could (what the app used to be)", async () => {
    await asSuperuser(NAME, async (c) => {
      await c.query(`COPY (SELECT 1) TO PROGRAM 'cat > /dev/null'`);
      expect((await c.query("SELECT pg_read_file('PG_VERSION') AS v")).rows[0].v).toMatch(/^\d+/);
    });
  });

  it("the step does not pick up what the app may have planted in the database", async () => {
    // A search path on the database, and a function named like a built-in one that the step uses.
    await app.query("CREATE TABLE ran (who text)");
    await app.query("CREATE FUNCTION pg_get_userbyid(oid) RETURNS name LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.ran VALUES (current_user); RETURN 'x'; END $$");
    await app.query(`ALTER DATABASE ${NAME} SET search_path = public, pg_catalog`);
    expect(await prepareAppRole(target, superuser)).toEqual({ created: false, handedOver: 0 });
    expect((await app.query("SELECT * FROM ran")).rows).toEqual([]);
  });

  it("gets the password in the settings, so a new one there takes effect at the next start", async () => {
    await prepareAppRole({ ...target, password: "another one" }, superuser);
    // Over the network the server asks for a password; a development server may trust this machine, so read what is stored.
    const stored = () => asSuperuser("postgres", async (c) => (await c.query("SELECT rolpassword FROM pg_authid WHERE rolname = $1", [NAME])).rows[0].rolpassword as string);
    const before = await stored();
    expect(before).toMatch(/^SCRAM-SHA-256\$/);
    await prepareAppRole(target, superuser);
    expect(await stored()).not.toBe(before);
  });
});

describe("the settings", () => {
  const good = { POSTGRES_PASSWORD: "super-secret", DATABASE_URL: `postgresql://${DB_APP_ROLE}:own%2Fsecret@db:5432/servicedesk?schema=public` };

  it("are read from DATABASE_URL", () => {
    expect(appRoleTarget(good)).toEqual({ host: "db", port: 5432, database: "servicedesk", role: DB_APP_ROLE, password: "own/secret" });
  });

  it.each([
    ["the superuser in DATABASE_URL", { ...good, DATABASE_URL: "postgresql://servicedesk:super-secret@db:5432/servicedesk" }, /must not use the database superuser/],
    ["the superuser's password", { ...good, DATABASE_URL: `postgresql://${DB_APP_ROLE}:super-secret@db:5432/servicedesk` }, /has the superuser's password/],
    ["no password", { ...good, DATABASE_URL: `postgresql://${DB_APP_ROLE}@db:5432/servicedesk` }, /has no password/],
    ["a password that breaks the address", { ...good, DATABASE_URL: `postgresql://${DB_APP_ROLE}:super/secret@db:5432/servicedesk` }, /cannot be read/],
    ["no superuser password", { ...good, POSTGRES_PASSWORD: "" }, /POSTGRES_PASSWORD is not set/],
  ])("are refused with %s, saying what to do and never showing a password", (_what, env, message) => {
    let text = "";
    try {
      appRoleTarget(env);
    } catch (e) {
      text = (e as Error).message;
    }
    expect(text).toMatch(message);
    expect(text).not.toMatch(/super.secret|own.2Fsecret/);
  });

  it("the app warns at the start while it still signs in as the superuser", () => {
    const warned = (DATABASE_URL: string, NODE_ENV = "production") => checkEnvironment({ NODE_ENV, DATABASE_URL }).warnings.some((w) => w.includes("database superuser"));
    expect(warned("postgresql://servicedesk:x@db:5432/servicedesk")).toBe(true);
    expect(warned(good.DATABASE_URL)).toBe(false);
    expect(warned("postgresql://servicedesk:x@localhost:5433/servicedesk", "development")).toBe(false);
  });
});

describe("the server's scripts and compose files", () => {
  const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

  it("use the superuser only to look up roles and to make, rename and drop databases", () => {
    for (const file of ["backup.sh", "backup-offsite.sh", "restore.sh", "restore-drill.sh", "db-user.sh"]) {
      const lines = read(`scripts/${file}`).split("\n").filter((l) => /-U servicedesk(?!_app)\b/.test(l));
      for (const line of lines) expect(`${file}: ${line}`).toMatch(/-U servicedesk -d postgres/);
    }
    expect(read("scripts/restore.sh")).toMatch(/pg_restore -U "\$APP_ROLE"/);
    expect(read("scripts/restore.sh")).toContain(`APP_ROLE="${DB_APP_ROLE}"`);
    expect(read("scripts/restore-drill.sh")).toMatch(/pg_restore -U servicedesk_app/);
  });

  it("make the role before the migrations, and keep the superuser's password out of the app's containers", () => {
    const prod = read("docker-compose.prod.yml");
    expect(prod).toMatch(/environment: &no-superuser\n.*\n\s+POSTGRES_PASSWORD: ""/);
    expect(prod).toMatch(/\n  migrate:[\s\S]*?environment: \*no-superuser[\s\S]*?db-role:\n\s+condition: service_completed_successfully/);
    expect(read(".env.deploy.example")).toContain(`postgresql://${DB_APP_ROLE}:`);
  });
});
