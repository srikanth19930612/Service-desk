// Phase 510: switching the password manager on. Setup > Password manager and the two guides give
// the same commands; the page is named in Setup for administrators of the whole desk only; and
// what is read from an uploaded file is what the file says.
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { setupGroupsFor } from "@/app/(console)/admin/groups-for";
import { ADMIN_SECTIONS } from "@/app/(console)/admin/nav";
import PasswordManagerPage from "@/app/(console)/admin/password-manager/page";
import type { Grant, Scope } from "@/lib/permissions";
import { ADD_KINDS, kindCounts, kindFromText, KIND_GROUPS, kindLabel, whatOf } from "./kinds";
import { KEY_BACK_STEPS, SWITCH_ON_STEPS } from "./switch-on";

const person = vi.hoisted(() => ({ scope: "ALL" as Scope, grants: [] as Grant[] }));
const kept = vi.hoisted(() => ({ logins: 0, copy: null as null | { saved: boolean; by?: string; at?: string } }));
vi.mock("@/lib/db", () => ({ db: { credential: { count: async () => kept.logins } } }));
vi.mock("@/lib/vault/key-saved", () => ({ keySavedState: async () => kept.copy ?? { saved: false } }));
vi.mock("@/app/(console)/admin/password-manager/actions", () => ({ confirmKeySavedAction: async () => undefined }));
vi.mock("@/lib/auth/session", () => ({ requirePermission: async () => ({ scope: person.scope, user: { grants: person.grants } }) }));
vi.mock("@/app/(console)/admin/password-manager/access-lists", () => ({ AccessLists: () => "WHO HAS ACCESS" }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const GUIDES = ["docs/DEPLOYMENT.md", "docs/guides/operations/operations-guide.md"].map((file) => ({ file, text: readFileSync(path.join(process.cwd(), file), "utf8").replace(/\r\n/g, "\n") }));
const PAGE = "/admin/password-manager";

describe("the commands that switch it on", () => {
  it("put a lost key back from the saved copy, and are in the deployment guide too", () => {
    expect(GUIDES[0].text).toContain(KEY_BACK_STEPS[0].commands);
    expect(KEY_BACK_STEPS[0].commands).not.toContain("openssl");
    expect(KEY_BACK_STEPS[0].commands.indexOf("STOP")).toBeLessThan(KEY_BACK_STEPS[0].commands.indexOf("sed -i"));
  });

  it("are the same on the page and in the two guides that name them", () => {
    for (const { file, text } of GUIDES) for (const step of SWITCH_ON_STEPS) expect(text.includes(step.commands), `${step.title}, ${file}`).toBe(true);
  });

  it("never replace a key, and never carry one", () => {
    const [make] = SWITCH_ON_STEPS;
    // The check for a key that is there comes before anything is written.
    expect(make.commands.indexOf("STOP")).toBeLessThan(make.commands.indexOf("sed -i"));
    expect(make.commands.indexOf("else")).toBeLessThan(make.commands.indexOf("openssl"));
    // A line end first: the settings file may end without one, and the key would join its last line.
    expect(make.commands).toContain("printf '\\nVAULT_KEY=");
    for (const step of SWITCH_ON_STEPS) expect(step.commands).not.toMatch(/[A-Za-z0-9+/]{43}=/);
  });
});

describe("the page in Setup", () => {
  const all = (scope: Scope): Grant[] => ADMIN_SECTIONS.map((s) => ({ module: s.module, action: "manage", scope }));
  const links = (grants: Grant[]) => setupGroupsFor(grants).flatMap((g) => g.links.map((l) => l.href));

  it("is named for administrators of the whole desk, and for nobody else", () => {
    expect(links(all("ALL"))).toContain(PAGE);
    // Someone who looks after some sites never gets it. How much of the rest of Setup they get is
    // Phase 502's rule, not this one's: no other page carries the mark.
    expect(links(all("SITE"))).not.toContain(PAGE);
    const every = ADMIN_SECTIONS.flatMap((s) => s.links);
    expect(every.filter((l) => l.wholeDesk).map((l) => l.href)).toEqual([PAGE, "/automation"]);
    expect(links(all("ALL"))).toEqual(every.map((l) => l.href));
    // Another Setup right for the whole desk does not name it either.
    expect(links(all("ALL").filter((g) => g.module !== "admin.users"))).not.toContain(PAGE);
    expect(links([])).toEqual([]);
  });

  it("tells the browser what to show, not which right it asks for", () => {
    for (const group of setupGroupsFor(all("ALL"))) {
      expect(Object.keys(group).sort()).toEqual(["links", "title"]);
      for (const link of group.links) for (const k of Object.keys(link)) expect(["href", "label", "short"]).toContain(k);
    }
  });
});

describe("what the page says", () => {
  const had = process.env.VAULT_KEY;
  afterAll(() => {
    if (had === undefined) delete process.env.VAULT_KEY;
    else process.env.VAULT_KEY = had;
  });
  const page = async () => renderToStaticMarkup(await PasswordManagerPage());

  it("off: that it is off, and every command; on: where it is, and no command; the key in neither", async () => {
    delete process.env.VAULT_KEY;
    const off = await page();
    expect(off).toContain('data-password-manager="off"');
    expect(off).toContain("Password manager: off");
    for (const step of SWITCH_ON_STEPS) expect(off).toContain(step.title);
    expect(off).toContain("scripts/vault-key.sh status");
    // Nothing to open yet, and nowhere to type a key.
    expect(off).not.toContain('href="/passwords');
    expect(off).not.toMatch(/<(input|textarea|form)/);

    const key = Buffer.alloc(32, 5).toString("base64");
    process.env.VAULT_KEY = key;
    const on = await page();
    expect(on).toContain('data-password-manager="on"');
    expect(on).toContain('href="/passwords"');
    expect(on).toContain('href="/admin/audit-log?entity=Credential"');
    expect(on).not.toContain(key);
    // Who has access is for an administrator whose own role opens every password; another is told so.
    expect(on).not.toContain("WHO HAS ACCESS");
    person.grants = [{ module: "admin.users", action: "manage", scope: "ALL" }, ...["view", "reveal", "edit"].map((action) => ({ module: "passwords", action, scope: "ALL" as const }))];
    expect(await page()).toContain("WHO HAS ACCESS");
    person.grants = [];
    // The safety copy is the one thing it asks for; what only the server's keeper needs is folded away.
    expect(on).toContain('data-safety-copy="open"');
    kept.copy = { saved: true, by: "Priya Nair", at: "28 Dec 2026" };
    const done = await page();
    kept.copy = null;
    expect(done).toContain("Safety copy: done");
    expect(done).toContain("Priya Nair");
  });

  it("a desk that keeps logins but lost its key: put it back, and never make a new one", async () => {
    delete process.env.VAULT_KEY;
    kept.logins = 38;
    const lost = await page();
    kept.logins = 0;
    expect(lost).toContain('data-password-manager="key-missing"');
    expect(lost).toContain("This desk keeps 38 logins");
    expect(lost).toContain("Do not make a new key.");
    expect(lost).toContain("Paste your saved copy of the key");
    expect(lost).not.toContain("openssl");
    expect(lost).not.toContain("Make the key");
  });

  it("is closed to an administrator of some sites", async () => {
    person.scope = "SITE";
    await expect(PasswordManagerPage()).rejects.toThrow("REDIRECT:/forbidden");
    person.scope = "ALL";
  });
});

describe("the kinds of system", () => {
  it("know video management software by what people write", () => {
    for (const text of ["VMS", "vms", "Video management (VMS)", "Genetec", "VMS software", "Video management"]) expect(kindFromText(text)).toBe("vms");
    expect(kindLabel("vms")).toBe("Video management (VMS)");
    // The recorder itself stays what it was.
    expect(kindFromText("NVR")).toBe("camera");
  });

  it("are each added as hardware or as an application", () => {
    for (const { kind } of KIND_GROUPS) expect(ADD_KINDS[whatOf(kind)] as readonly string[], kind).toContain(kind);
    expect([whatOf("switch"), whatOf("storage"), whatOf("application"), whatOf("database")]).toEqual(["hardware", "hardware", "application", "application"]);
  });

  it("count what one site has, in one line", () => {
    expect(kindCounts([{ kind: "switch", n: 30 }, { kind: "server", n: 5 }, { kind: "vms", n: 1 }, { kind: "storage", n: 2 }])).toBe("38 logins: Server 5, Switch 30, Storage 2, Video management (VMS) 1");
    expect(kindCounts([{ kind: "firewall", n: 1 }])).toBe("1 login: Firewall 1");
    // A kind no longer known counts as Other, once.
    expect(kindCounts([{ kind: "other", n: 1 }, { kind: "gone", n: 2 }])).toBe("3 logins: Other 3");
  });
});
