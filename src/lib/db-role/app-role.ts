// SEC-34: the database role the app signs in as. The PostgreSQL image makes "servicedesk" a
// superuser, and its first superuser can never lose that: whoever can run SQL as it can run
// commands in the database container. So the app, its migrations and restores use a second role
// that owns the desk's database and nothing else. This makes that role, or brings it up to date,
// and hands it everything the superuser still owns in the database. Safe to run at every start.
import { Client } from "pg";

/** The superuser the PostgreSQL image made. Only this step and the swap in restore.sh use it. */
export const DB_SUPERUSER = "servicedesk";
/** The role in DATABASE_URL. The scripts in scripts/ use it by this name too. */
export const DB_APP_ROLE = "servicedesk_app";

export type AppRoleTarget = { host: string; port: number; database: string; role: string; password: string };

const HOW =
  `Set DATABASE_URL in .env.deploy to postgresql://${DB_APP_ROLE}:<password>@db:5432/servicedesk?schema=public, ` +
  "with a new password of its own (openssl rand -hex 32). See docs/DEPLOYMENT.md, section 3.";

/** Where the app connects and as whom, from its settings. Throws, saying what to change, when they will not do. */
export function appRoleTarget(env: Record<string, string | undefined>, role = DB_APP_ROLE): AppRoleTarget {
  if (!env.POSTGRES_PASSWORD) throw new Error("POSTGRES_PASSWORD is not set: it is needed to prepare the app's database role.");
  let url: URL;
  let user: string;
  let password: string;
  try {
    url = new URL(env.DATABASE_URL ?? "");
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    // Never the value itself: it holds the password.
    throw new Error(`DATABASE_URL cannot be read (a password with / in it must be encoded as %2F). ${HOW}`);
  }
  const database = decodeURIComponent(url.pathname.slice(1));
  if (user !== role) throw new Error(`DATABASE_URL signs in as "${user}", but the app must not use the database superuser. ${HOW}`);
  if (!password) throw new Error(`DATABASE_URL has no password. ${HOW}`);
  if (password === env.POSTGRES_PASSWORD) throw new Error(`DATABASE_URL has the superuser's password (POSTGRES_PASSWORD). ${HOW}`);
  if (!url.hostname || !database) throw new Error(`DATABASE_URL names no server or no database. ${HOW}`);
  return { host: url.hostname, port: Number(url.port || 5432), database, role, password };
}

/** The statements that hand over what `$1` does not own yet, dependants of a table excepted (they follow it). */
const OWNER_STATEMENTS = [
  `SELECT format('ALTER SCHEMA %I OWNER TO %I', n.nspname, $1::text) AS sql
     FROM pg_namespace n
    WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema', 'public') AND pg_get_userbyid(n.nspowner) <> $1`,
  `SELECT format('ALTER TABLE %I.%I OWNER TO %I', n.nspname, c.relname, $1::text) AS sql
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND pg_get_userbyid(c.relowner) <> $1
    ORDER BY c.oid`,
  // Read after the tables have moved: the sequences of their columns have gone with them.
  `SELECT format('ALTER SEQUENCE %I.%I OWNER TO %I', n.nspname, c.relname, $1::text) AS sql
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'S' AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND pg_get_userbyid(c.relowner) <> $1`,
  // Enums, domains, ranges and free-standing row types; array types follow their element.
  `SELECT format('ALTER TYPE %I.%I OWNER TO %I', n.nspname, t.typname, $1::text) AS sql
     FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace LEFT JOIN pg_class c ON c.oid = t.typrelid
    WHERE (t.typtype IN ('e', 'd', 'r') OR (t.typtype = 'c' AND c.relkind = 'c'))
      AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND pg_get_userbyid(t.typowner) <> $1`,
  `SELECT format('ALTER ROUTINE %s OWNER TO %I', p.oid::regprocedure, $1::text) AS sql
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND pg_get_userbyid(p.proowner) <> $1`,
  `SELECT format('ALTER DATABASE %I OWNER TO %I', d.datname, $1::text) AS sql
     FROM pg_database d WHERE d.datname = current_database() AND pg_get_userbyid(d.datdba) <> $1`,
];

/** Makes or updates the role and hands it the database, all or nothing. Returns what it had to do. */
export async function prepareAppRole(target: AppRoleTarget, superuser: { user: string; password: string }): Promise<{ created: boolean; handedOver: number }> {
  const client = new Client({
    host: target.host,
    port: target.port,
    database: target.database,
    user: superuser.user,
    password: superuser.password,
    // This runs as superuser in a database the app controls: nothing the app could put there
    // (a search path set on the database, a function named like a built-in one) may be picked up.
    options: "-c search_path=pg_catalog -c lock_timeout=20s",
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    const role = client.escapeIdentifier(target.role);
    const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [target.role]);
    if (!rowCount) await client.query(`CREATE ROLE ${role}`);
    await client.query(
      `ALTER ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${client.escapeLiteral(target.password)}`,
    );
    let handedOver = 0;
    for (const list of OWNER_STATEMENTS) {
      for (const { sql } of (await client.query<{ sql: string }>(list, [target.role])).rows) {
        await client.query(sql);
        handedOver++;
      }
    }
    await client.query("COMMIT");
    return { created: !rowCount, handedOver };
  } finally {
    // Ends the transaction too when a statement failed: nothing is left half handed over.
    await client.end();
  }
}
