// Phase 396: known holes in the packages the desk runs on. Fails for a high or critical one, except
// those listed here with the reason they cannot reach us and a day to look at them again.
//
//   npm run audit:deps
//
// Never "npm audit fix --force": for the Prisma entry below its "fix" is a version from before ours.
import { spawnSync } from "node:child_process";

const ACCEPTED = [
  {
    id: "GHSA-7589-6fvf-x4pw",
    until: "2027-03-31",
    why: "effect (inside the Prisma command line, through @prisma/config): a slow pattern in template schemas. Only `prisma migrate` and `generate` load it, on our own files; no visitor's text reaches it. Prisma 7 pins the version; a newer Prisma ends this.",
  },
  {
    id: "GHSA-42h4-gpjh-8xhf",
    until: "2027-01-31",
    why: "domutils 3, inside mailparser's HTML-to-text step. Timed on 2026-12-26 with mails nested and widened up to 80,000 times: none took over a second, as mailparser limits the nesting first. mailparser 3.15.11 brings the fix; it was a day old then.",
  },
  {
    id: "GHSA-67qx-9g9r-35qr",
    until: "2027-01-31",
    why: "As above; feeds are never read.",
  },
];

const r = spawnSync("npm audit --omit=dev --json", { shell: true, encoding: "utf8", maxBuffer: 50_000_000 });
let report;
try {
  report = JSON.parse(r.stdout);
} catch {
  report = {};
}
if (!report.vulnerabilities) {
  console.error(`The audit gave no answer: ${report.message ?? r.stderr.slice(-500)}`);
  process.exit(2);
}
const today = new Date().toISOString().slice(0, 10);
const found = new Map();
for (const [name, v] of Object.entries(report.vulnerabilities)) {
  for (const a of v.via) if (typeof a === "object") found.set(a.url.split("/").at(-1), { package: name, severity: a.severity, title: a.title, url: a.url });
}
let bad = 0;
for (const [id, f] of found) {
  const ok = ACCEPTED.find((a) => a.id === id);
  if (ok && ok.until >= today) console.log(`accepted until ${ok.until}: ${f.package}, ${f.title}\n  ${ok.why}`);
  else if (["high", "critical"].includes(f.severity)) {
    bad++;
    console.log(`${f.severity.toUpperCase()}: ${f.package}, ${f.title}\n  ${f.url}${ok ? "\n  Accepted before, but its day has passed: look at it again." : ""}`);
  } else console.log(`${f.severity}: ${f.package}, ${f.title} (${f.url})`);
}
for (const a of ACCEPTED) if (!found.has(a.id)) console.log(`${a.id} is no longer reported: take it out of scripts/audit-deps.mjs.`);
console.log(bad ? `${bad} to fix.` : "No high or critical hole is open.");
process.exit(bad ? 1 : 0);
