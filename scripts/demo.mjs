// The demo desk (Phase 512): a database of its own on this PC, filled with made-up customers, so new
// screens can be tried without touching real data. Never for a live server.
//
//   node scripts/demo.mjs setup    makes the settings file (.env.demo) and fills the database afresh
//   node scripts/demo.mjs start    starts the website (http://localhost:3100) and the worker
//   node scripts/demo.mjs code     says how to sign in: the address, the password and the code of this half minute
//
// The sign-in details are random, made on this PC and kept in .env.demo, which git leaves out.
import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

const FILE = ".env.demo";
const DATABASE = "sd_demo";
const PORT = "3100";
const secret = () => randomBytes(32).toString("base64");

function makeSettings() {
  if (existsSync(FILE)) return;
  const url = new URL(parseEnv(readFileSync(".env", "utf8")).DATABASE_URL);
  if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("The demo only uses a database on this PC.");
  url.pathname = `/${DATABASE}`;
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const values = {
    DATABASE_URL: url.href,
    SESSION_SECRET: secret(),
    SETTINGS_SECRET_KEY: secret(),
    VAULT_KEY: secret(),
    APP_URL: `http://localhost:${PORT}`,
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "3025",
    SMTP_USER: "",
    SMTP_PASSWORD: "",
    SMTP_FROM: "Demo Service Desk <desk@demo.example>",
    IMAP_HOST: "",
    SEED_ADMIN_EMAIL: "priya.nair@demo.example",
    SEED_ADMIN_PASSWORD: `Demo-${randomBytes(6).toString("hex")}`,
    DEMO_PHONE_SECRET: [...randomBytes(32)].map((b) => letters[b % 32]).join(""),
  };
  writeFileSync(FILE, `# The demo desk on this PC only (scripts/demo.mjs). Made-up data; nothing here opens anything real.\n${Object.entries(values).map(([k, v]) => `${k}="${v}"`).join("\n")}\n`);
}

const env = () => ({ ...process.env, ...parseEnv(readFileSync(FILE, "utf8")) });
function run(args) {
  const done = spawnSync(process.execPath, args, { stdio: "inherit", env: env() });
  if (done.status !== 0) process.exit(done.status ?? 1);
}
const PRISMA = "node_modules/prisma/build/index.js";
const TSX = "node_modules/tsx/dist/cli.mjs";

const what = process.argv[2];
if (what === "setup") {
  makeSettings();
  if (new URL(env().DATABASE_URL).pathname !== `/${DATABASE}`) throw new Error(`${FILE} names another database than ${DATABASE}.`);
  run([TSX, "prisma/seed-demo.ts", "clear"]);
  run([PRISMA, "migrate", "deploy"]);
  run([TSX, "prisma/seed.ts"]);
  run([TSX, "prisma/seed-demo.ts"]);
} else if (what === "start") {
  const parts = [["node_modules/next/dist/bin/next", "dev", "--port", PORT], [TSX, "src/worker/index.ts"]].map((args) => spawn(process.execPath, args, { stdio: "inherit", env: env() }));
  const stop = () => parts.forEach((p) => p.kill());
  parts.forEach((p) => p.on("exit", stop));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} else if (what === "code") {
  const { SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, DEMO_PHONE_SECRET } = env();
  const bits = [...DEMO_PHONE_SECRET].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", key).update(step).digest();
  const at = mac[19] & 15;
  const code = String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  console.log(`Open     http://localhost:${PORT}\nEmail    ${SEED_ADMIN_EMAIL}\nPassword ${SEED_ADMIN_PASSWORD}\nCode     ${code}   (a new one every 30 seconds; each works once)`);
} else {
  console.log("node scripts/demo.mjs setup | start | code");
  process.exit(1);
}
