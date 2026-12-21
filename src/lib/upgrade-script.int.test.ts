// Phase 395: scripts/upgrade.sh, the server's upgrade. On 19 December 2026 a release left the desk
// unreachable: the commands that made it wrote the proxy's settings file for its owner only, and
// nothing looked at the desk the way people reach it. The script backs up, tries the new version on
// a copy of the backup, starts it, asks for the sign-in page at the public address and starts the
// old version again when that fails. Its steps are tried in a throwaway Linux container with
// stand-ins for git, docker and the web (scripts/test/upgrade.sh).
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const IMAGE = "node:24-bookworm-slim";
const haveImage = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" }).status === 0;
const script = readFileSync("scripts/upgrade.sh", "utf8").replace(/\r/g, "");

describe("the server's upgrade script", () => {
  it.skipIf(!haveImage)("upgrades, looks at the desk as people reach it, and goes back when it does not answer", { timeout: 240_000 }, () => {
    const out = execFileSync(
      "docker",
      ["run", "--rm", "--network", "none", "-v", `${path.resolve("scripts").replace(/\\/g, "/")}:/in:ro`, IMAGE, "bash", "-c", "tr -d '\\r' < /in/test/upgrade.sh > /t.sh; bash /t.sh /in"],
      { encoding: "utf8" },
    );
    expect(out.split("\n").filter((l) => l.startsWith("not ok") || l.startsWith("#"))).toEqual([]);
    expect(out.match(/^ok /gm)).toHaveLength(39);
  });

  it("is read to its end before anything runs, as an upgrade replaces the file itself", () => {
    expect(script.trimEnd().endsWith('main "$@"; exit')).toBe(true);
    // Nothing runs outside a function before that line but settings.
    const outside = script.split("\n").filter((l) => /^[a-z]/.test(l) && !/^[a-z_]+\(\) \{/.test(l));
    expect(outside).toEqual(["set -euo pipefail", "export MSYS_NO_PATHCONV=1", 'main "$@"; exit']);
  });

  it("writes only its own kept files for their owner alone", () => {
    // A mask for the whole script would hide the files git writes from the proxy.
    const masks = script.split("\n").filter((l) => l.includes("umask 077"));
    expect(masks.length).toBeGreaterThan(0);
    for (const line of masks) expect(line).toMatch(/\( umask 077; [^)]*(\$KEEP|\$LOG)/);
    expect(script).toContain('case "$(umask)" in *[4567]) umask 022 ;; esac');
  });

  it("never touches the database when it goes back", () => {
    // It names scripts/restore.sh for a person to run; it runs nothing that writes to the database.
    expect(script).not.toMatch(/psql|pg_restore|^\s*(bash )?scripts\/restore\.sh|migrate (reset|resolve)|down -v|volume rm/m);
  });
});
