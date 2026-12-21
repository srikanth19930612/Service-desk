// Phase 396: the integration tests in parts, each on a fresh database of its own, side by side. The
// shared development database is not used, so nothing it holds can help or break a test, and nothing
// in it changes. The same parts run in .github/workflows/checks.yml.
//
//   npm run test:int:split              four parts
//   npm run test:int:split -- 6         six parts
//   npm run test:int:split -- 4 --keep  keeps the databases afterwards, to look into
//   npm run test:int:split -- 1 src/lib/phase34.int.test.ts   only these files
//
// It needs the development database server (npm run db:up): the databases are made there, named
// sdcheck_<process>_<part>, and dropped at the end.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const parts = Number(args.find((a) => /^\d+$/.test(a)) ?? 4);
const keep = args.includes("--keep");
const only = args.filter((a) => /^[\w./\\-]+\.ts$/.test(a)).join(" ");
const base = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("DATABASE_URL is not on this computer: the tests are not run there.");
const name = (n) => `sdcheck_${process.pid}_${n}`;
const urlOf = (db) => Object.assign(new URL(base), { pathname: `/${db}` }).toString();
const temp = mkdtempSync(path.join(os.tmpdir(), "sdcheck-"));

function run(command, env, onLine) {
  return new Promise((resolve) => {
    const p = spawn(command, { shell: true, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    for (const s of [p.stdout, p.stderr])
      s.on("data", (d) => {
        out += d;
        onLine?.(String(d));
      });
    p.on("close", (code) => resolve({ code, out }));
  });
}

const admin = new pg.Client({ connectionString: urlOf("postgres") });
await admin.connect();
let failed = 0;
try {
  const first = name(0);
  await admin.query(`CREATE DATABASE "${first}"`);
  // A password for the seeded administrator, for this run only; the seed needs one.
  const env = { DATABASE_URL: urlOf(first), SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD || `Sd-${process.pid}-${Date.now()}-check` };
  for (const step of ["npx prisma migrate deploy", "npx prisma db seed"]) {
    const r = await run(step, env);
    if (r.code !== 0) throw new Error(`${step} failed:\n${r.out.slice(-3000)}`);
  }
  for (let i = 1; i <= parts; i++) await admin.query(`CREATE DATABASE "${name(i)}" TEMPLATE "${first}"`);
  const started = Date.now();
  await Promise.all(
    Array.from({ length: parts }, async (_, k) => {
      const i = k + 1;
      const report = path.join(temp, `${i}.json`);
      const r = await run(`npx vitest run --config vitest.int.config.ts ${only} --shard=${i}/${parts} --reporter=json --outputFile="${report}"`, {
        ...env,
        DATABASE_URL: urlOf(name(i)),
        STORAGE_DIR: path.join(temp, `storage-${i}`),
      });
      let j;
      try {
        j = JSON.parse(readFileSync(report, "utf8"));
      } catch {
        failed++;
        console.log(`part ${i}: no result\n${r.out.slice(-3000)}`);
        return;
      }
      console.log(`part ${i}/${parts}: ${j.numPassedTests} passed, ${j.numFailedTests} failed, ${j.numPendingTests} skipped (${Math.round((Date.now() - started) / 1000)} s)`);
      if (r.code !== 0) failed++;
      for (const f of j.testResults.filter((t) => t.status !== "passed")) {
        console.log(`  ${path.relative(process.cwd(), f.name)}${f.message ? `: ${f.message.split("\n")[0]}` : ""}`);
        for (const t of f.assertionResults.filter((a) => a.status === "failed")) console.log(`    - ${t.fullName}: ${(t.failureMessages[0] ?? "").split("\n")[0].slice(0, 300)}`);
      }
    }),
  );
} finally {
  if (!keep) for (let i = 0; i <= parts; i++) await admin.query(`DROP DATABASE IF EXISTS "${name(i)}" WITH (FORCE)`);
  await admin.end();
  rmSync(temp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
