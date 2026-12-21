// Phase 167: the load test kit. A copy of the production setup (same image, its own database),
// people and a year of requests made in it, then many people at once, a few browsers writing and
// mail coming in, with a report. docs/LOAD-TEST.md explains it.
//
//   npm run load -- up                      start the copy (seeded and marked the first time)
//   npm run load -- prepare --technicians 20 --requesters 80 --requests 2000
//   npm run load -- run --people 50 --seconds 300     or   --ramp 10,25,50,100 --step-seconds 120
//   npm run load -- cleanup                 take out everything the kit made
//   npm run load -- down [--wipe]           stop the copy (--wipe also deletes its data)
//
// The kit reads only its own settings file (.env.load, or LOAD_ENV_FILE), never .env or .env.deploy.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { judge, loadEnvFile, parseEnvFile, parseOptions, reportMarkdown, runSettings, summariseSteps, writerStats, type LoadResult, type Options } from "../../src/lib/load/plan";
import { runLoad } from "./runner";

const ENV_FILE = process.env.LOAD_ENV_FILE || ".env.load";
const COMPOSE = ["compose", "--env-file", ENV_FILE, "-f", "docker-compose.load.yml"];
const IMAGE = process.env.LOAD_IMAGE || "servicedesk:latest";
const log = (line: string) => console.log(line);

class DockerError extends Error {}

function docker(args: string[], quiet = false) {
  const r = spawnSync("docker", args, { stdio: quiet ? "ignore" : "inherit" });
  if (r.error) throw new Error(`Docker could not be started (${r.error.message}); is it installed and on the PATH?`);
  if (r.status !== 0) throw new DockerError(`docker ${args.slice(0, 6).join(" ")} ... stopped with code ${r.status}.`);
}

/** The copy's settings; the kit's database connection comes from here and nowhere else. */
function loadEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} is missing: run \`npm run load -- up\` first.`);
  const env = parseEnvFile(readFileSync(ENV_FILE, "utf8"));
  if (!env.LOAD_HOST_DATABASE_URL) throw new Error(`${ENV_FILE} has no LOAD_HOST_DATABASE_URL.`);
  return env;
}

/** The kit's database functions, connected to the copy (the client reads DATABASE_URL when first imported). */
async function connect(env: Record<string, string>) {
  process.env.DATABASE_URL = env.LOAD_HOST_DATABASE_URL;
  for (const key of ["SETTINGS_SECRET_KEY", "APP_URL", "APP_TIME_ZONE", "TZ"]) if (env[key]) process.env[key] = env[key];
  return import("../../src/lib/load/kit");
}

async function waitForHealth(target: string, seconds: number) {
  for (const until = Date.now() + seconds * 1000; Date.now() < until; ) {
    try {
      if ((await fetch(`${target}/api/health`, { signal: AbortSignal.timeout(5000) })).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${target} did not answer its health check within ${seconds} s; see \`docker compose --env-file ${ENV_FILE} -f docker-compose.load.yml logs web\`.`);
}

async function up() {
  if (!existsSync(ENV_FILE)) {
    writeFileSync(ENV_FILE, loadEnvFile({ password: () => randomBytes(24).toString("base64url"), key: () => randomBytes(32).toString("base64") }), { mode: 0o600 });
    log(`Made ${ENV_FILE} with fresh secrets for the copy (it is not committed; keep it out of chat and tickets).`);
  }
  const env = loadEnv();
  try {
    docker(["image", "inspect", IMAGE], true);
  } catch (e) {
    if (!(e instanceof DockerError)) throw e;
    throw new Error(`There is no ${IMAGE} image yet. Build production's image first: docker compose --env-file .env.deploy -f docker-compose.prod.yml build`);
  }
  log("Starting the copy's database and applying migrations...");
  docker([...COMPOSE, "run", "--rm", "migrate"]);
  const kit = await connect(env);
  const { db } = await import("../../src/lib/db");
  if (!(await kit.isLoadCopy())) {
    if ((await db.user.count()) > 0) {
      throw new Error("The copy's database already holds people but was not made by the kit (a restored backup?). The kit will not use it: run `npm run load -- down --wipe` and start again.");
    }
    log("A new copy: seeding it with the desk's starting data...");
    docker([...COMPOSE, "run", "--rm", "migrate", "npm", "run", "db:seed"]);
    await kit.markLoadCopy();
  }
  docker([...COMPOSE, "up", "-d", "web", "worker"]);
  await waitForHealth(env.LOAD_TARGET, 180);
  log(`The copy is up at ${env.LOAD_TARGET}. Next: npm run load -- prepare`);
  await db.$disconnect();
}

async function prepare(o: Options) {
  const env = loadEnv();
  const kit = await connect(env);
  const { numberOption } = await import("../../src/lib/load/plan");
  const wanted = {
    technicians: numberOption(o, "technicians", 20, { min: 1, max: 2000, whole: true }),
    requesters: numberOption(o, "requesters", 80, { min: 1, max: 20_000, whole: true }),
    requests: numberOption(o, "requests", 2000, { min: 0, max: 200_000, whole: true }),
  };
  log(`Making ${wanted.technicians} technicians, ${wanted.requesters} requesters and ${wanted.requests} requests (what is already there counts)...`);
  const r = await kit.prepareLoad({ ...wanted, onProgress: (done, total) => log(`  ${done} of ${total} requests made`) });
  log(`Ready: ${r.technicians} technicians, ${r.requesters} requesters, ${r.requests} requests (${r.madePeople} people and ${r.madeRequests} requests new, ${r.seconds} s).`);
}

async function run(o: Options) {
  const env = loadEnv();
  const kit = await connect(env);
  await kit.requireLoadCopy();
  const people = await kit.loadPeople();
  const s = runSettings(o, { technicians: people.technicians.length, requesters: people.requesters.length });
  const target = typeof o.values.target === "string" ? o.values.target.replace(/\/$/, "") : env.LOAD_TARGET;
  const startedAt = new Date();
  log(`Load test against ${target}: ${s.steps.map((x) => `${x.people} people for ${x.seconds} s`).join(", then ")}; ${s.writers} writing, ${s.mailPerMinute} mails a minute.`);
  const out = await runLoad(kit, { target, ...s, log });
  const result: LoadResult = {
    startedAt: startedAt.toISOString(),
    target,
    thinkMs: s.thinkMs,
    technicianShare: s.technicianShare,
    steps: summariseSteps(s.steps, out.samples),
    writers: { count: s.writers, byFlow: writerStats(out.samples) },
    mail: out.mail,
    targets: s.targets,
  };
  const verdict = judge(result);
  const dir = path.join(typeof o.values.out === "string" ? o.values.out : "load-results", startedAt.toISOString().replace(/[:.]/g, "-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "results.json"), JSON.stringify({ runId: out.runId, result, verdict, samples: out.samples }, null, 1));
  writeFileSync(path.join(dir, "report.md"), reportMarkdown(result, verdict));
  log("");
  log([`${verdict.pass ? "Passed" : "Did not pass"}.`, ...verdict.findings].join(" "));
  log(`Report: ${path.join(dir, "report.md")}`);
  process.exitCode = verdict.pass ? 0 : 2;
}

async function cleanup() {
  const kit = await connect(loadEnv());
  const r = await kit.cleanupLoad();
  log(`Taken out: ${r.people} people, ${r.requests} requests and ${r.mails} mails made by the kit.`);
}

function down(o: Options) {
  loadEnv();
  docker([...COMPOSE, "down", ...(o.values.wipe ? ["--volumes"] : [])]);
  log(o.values.wipe ? "The copy is stopped and its data deleted." : "The copy is stopped; its data stays for next time.");
}

async function main() {
  const o = parseOptions(process.argv.slice(2));
  switch (o.command) {
    case "up":
      return up();
    case "prepare":
      return prepare(o);
    case "run":
      return run(o);
    case "cleanup":
      return cleanup();
    case "down":
      return down(o);
    default:
      log("Usage: npm run load -- up | prepare | run | cleanup | down   (docs/LOAD-TEST.md has the options)");
      process.exitCode = o.command ? 1 : 0;
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Close the database pool so the process ends.
    const { db } = await import("../../src/lib/db");
    await db.$disconnect().catch(() => {});
  });
