// Phase 396: the browser tests in parts, side by side: one production build, and for each part a web
// server, a copy of the development database and an attachment folder of its own. The development
// database is only read.
//
//   npm run test:e2e:split                      four parts
//   npm run test:e2e:split -- 5                 five parts
//   npm run test:e2e:split -- 2 phase19 phase49 only the files whose names hold these
//   SKIP_BUILD=1 npm run test:e2e:split         uses the build that is there
//
// It needs the development database server (npm run db:up) and about 1.5 GB of memory a part. The
// databases are named sde2e_<process>_<part> and dropped at the end.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const parts = Number(args.find((a) => /^\d+$/.test(a)) ?? 4);
const only = args.filter((a) => /^[A-Za-z][\w./-]*$/.test(a)).join(" ");
const FIRST_PORT = 3410;
// Phase 422: the password vault needs a key of its own; the run uses a throwaway one unless one is set.
const vaultKey = process.env.VAULT_KEY || randomBytes(32).toString("base64");
const CONTAINER = "servicedesk_svnt-db-1";
const base = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("DATABASE_URL is not on this computer: the tests are not run there.");
const source = base.pathname.slice(1);
const name = (n) => `sde2e_${process.pid}_${n}`;
const urlOf = (db) => Object.assign(new URL(base), { pathname: `/${db}` }).toString();
const temp = mkdtempSync(path.join(os.tmpdir(), "sde2e-"));
const servers = [];

function run(command, env) {
  return new Promise((resolve) => {
    const p = spawn(command, { shell: true, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (out = (out + d).slice(-20_000)));
    p.on("close", (code) => resolve({ code, out }));
  });
}
const must = async (what, command, env) => {
  const r = await run(command, env);
  if (r.code !== 0) throw new Error(`${what} failed:\n${r.out.slice(-3000)}`);
};

const admin = new pg.Client({ connectionString: urlOf("postgres") });
await admin.connect();
let failed = 0;
try {
  if (!process.env.SKIP_BUILD) {
    console.log("Building...");
    await must("The build", "npm run build");
  }
  // A dump rather than a template: the development database may be in use.
  const first = name(0);
  await admin.query(`CREATE DATABASE "${first}"`);
  await must("The copy of the database", `docker exec ${CONTAINER} sh -c "pg_dump -U ${base.username} -Fc --exclude-schema=pgboss ${source} | pg_restore -U ${base.username} --no-owner -d ${first}"`);
  for (let i = 1; i <= parts; i++) await admin.query(`CREATE DATABASE "${name(i)}" TEMPLATE "${first}"`);
  const files = path.resolve(process.env.STORAGE_DIR || "storage");
  const started = Date.now();
  await Promise.all(
    Array.from({ length: parts }, async (_, k) => {
      const i = k + 1;
      const port = FIRST_PORT + i;
      const storage = path.join(temp, `storage-${i}`);
      if (existsSync(files)) cpSync(files, storage, { recursive: true });
      const report = path.join(temp, `${i}.json`);
      const env = { DATABASE_URL: urlOf(name(i)), STORAGE_DIR: storage, APP_URL: `http://localhost:${port}`, E2E_PORT: String(port), E2E_RUNNING: "1", SECURITY_CONTACT: "security@e2e.test", VAULT_KEY: vaultKey };
      // Node itself, not npx: stopping it stops the server.
      const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], { env: { ...process.env, ...env }, stdio: "ignore" });
      servers.push(server);
      for (let n = 0; ; n++) {
        const ok = await fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false);
        if (ok) break;
        if (n > 60) throw new Error(`Server ${i} did not start.`);
        await new Promise((r) => setTimeout(r, 1000));
      }
      const r = await run(`npx playwright test ${only} --shard=${i}/${parts} --reporter=json --output="${path.join(os.tmpdir(), `servicedesk-e2e-split-${i}`)}"`, { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: report });
      let j;
      try {
        j = JSON.parse(readFileSync(report, "utf8"));
      } catch {
        failed++;
        console.log(`part ${i}: no result\n${r.out.slice(-3000)}`);
        return;
      }
      if (r.code !== 0) failed++;
      console.log(`part ${i}/${parts}: ${j.stats.expected} passed, ${j.stats.unexpected} failed, ${j.stats.skipped} skipped (${Math.round((Date.now() - started) / 1000)} s)`);
      const walk = (s, file) => {
        for (const spec of s.specs ?? [])
          if (!spec.ok) console.log(`  ${file}:${spec.line} ${spec.title}\n    ${(spec.tests[0]?.results.at(-1)?.error?.message ?? "").replace(/\u001b\[\d+m/g, "").split("\n").filter(Boolean).slice(0, 4).join(" | ").slice(0, 500)}`);
        for (const c of s.suites ?? []) walk(c, file);
      };
      for (const s of j.suites ?? []) walk(s, s.file);
      for (const e of j.errors ?? []) console.log(`  ${e.message?.split("\n")[0]}`);
    }),
  );
} finally {
  for (const s of servers) s.kill();
  for (let i = 0; i <= parts; i++) await admin.query(`DROP DATABASE IF EXISTS "${name(i)}" WITH (FORCE)`);
  await admin.end();
  if (process.platform === "win32") spawnSync("timeout", ["/t", "1"], { stdio: "ignore" });
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
