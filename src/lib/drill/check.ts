// Phase 168: what a restored copy holds and whether it is whole. Run inside the restore drill's
// throwaway copy (src/lib/drill/cli.ts), never against the live desk by the drill script. It only
// reads: counts, migrations, whether each Attachment row's file came back, and whether the saved
// passwords and keys open with the settings key given (never what they say).
import { access, readdir } from "node:fs/promises";
import { db } from "@/lib/db";
import { migrationFacts } from "@/lib/monitoring/gather";
import { openSecret, secretKey } from "@/lib/secret-box";
import { storagePath, storageRoot } from "@/lib/storage";
import { isSealed, sealedIn, type DrillFacts, type SecretPlace } from "./verdict";

function tally(place: string, sealed: string[]): SecretPlace {
  let opened = 0;
  for (const s of sealed) {
    try {
      openSecret(s);
      opened++;
    } catch {
      // Not with this key: counted, never shown.
    }
  }
  return { place, total: sealed.length, opened };
}

async function countFiles(dir: string): Promise<number> {
  let n = 0;
  try {
    for (const e of await readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await countFiles(`${dir}/${e.name}`) : e.isFile() ? 1 : 0;
  } catch {
    // No storage folder: no files.
  }
  return n;
}

export async function drillFacts(): Promise<DrillFacts> {
  const [people, technicians, requests, problems, changes, releases, assets, solutions, attachmentRows] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { userType: "TECHNICIAN" } }),
    db.request.count(),
    db.problem.count(),
    db.change.count(),
    db.release.count(),
    db.asset.count(),
    db.solution.count(),
    db.attachment.findMany({ select: { storageKey: true } }),
  ]);

  let missing = 0;
  const missingExamples: string[] = [];
  for (const a of attachmentRows) {
    let present = false;
    try {
      await access(storagePath(a.storageKey));
      present = true;
    } catch {
      present = false;
    }
    if (!present) {
      missing++;
      if (missingExamples.length < 5) missingExamples.push(a.storageKey);
    }
  }

  const [settings, totp, actions, calls] = await Promise.all([
    db.setting.findMany({ select: { value: true } }),
    db.user.findMany({ where: { totpSecret: { not: null } }, select: { totpSecret: true } }),
    db.customAction.findMany({ select: { config: true } }),
    db.webhookCall.findMany({ select: { headers: true } }),
  ]);

  return {
    counts: { people, technicians, requesters: people - technicians, requests, problems, changes, releases, assets, solutions, attachments: attachmentRows.length },
    migrations: await migrationFacts(),
    attachments: { rows: attachmentRows.length, missing, missingExamples },
    storageFiles: await countFiles(storageRoot()),
    secrets: [
      tally("Setup settings (mail servers, Microsoft)", settings.flatMap((s) => sealedIn(s.value))),
      tally("two-factor sign-in", totp.map((u) => u.totpSecret!).filter(isSealed)),
      tally("custom actions (webhook headers)", actions.flatMap((a) => sealedIn(a.config))),
      tally("logged webhook calls", calls.flatMap((c) => sealedIn(c.headers))),
    ],
    // The drill gives the copy a made-up key when none was kept (production will not start
    // without one) and says so with DRILL_KEY_GIVEN=0.
    keyGiven: secretKey() !== null && process.env.DRILL_KEY_GIVEN !== "0",
  };
}
