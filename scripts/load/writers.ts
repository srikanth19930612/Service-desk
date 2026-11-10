// Phase 167: the writing side of a load test. A few real browsers (headless Chromium, as the
// browser tests use) raise requests in the portal and add notes to requests, through the same
// forms people use, so the server's form handling is part of the test. Each browser signs in with
// a session the kit opened, never with a password.
import { chromium, type Browser, type BrowserContext } from "@playwright/test";
import type { LoadPerson } from "../../src/lib/load/kit";

type Kit = typeof import("../../src/lib/load/kit");

export const RAISE_FLOW = "Raise a request in the portal";
export const NOTE_FLOW = "Add a note to a request";

export type WriterOptions = {
  target: string;
  count: number;
  runId: string;
  thinkMs: number;
  timeoutMs: number;
  people: { technicians: LoadPerson[]; requesters: LoadPerson[] };
  stopped: () => boolean;
  record: (flow: string, ms: number, error: string | null) => void;
  /** Sessions the run must close at the end. */
  sessionIds: string[];
  log: (line: string) => void;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 160);

async function signedInContext(browser: Browser, kit: Kit, o: WriterOptions, person: LoadPerson): Promise<BrowserContext> {
  const session = await kit.openLoadSession(person.id);
  o.sessionIds.push(session.id);
  const ctx = await browser.newContext({ userAgent: "ServiceDesk load test (writer)" });
  ctx.setDefaultTimeout(o.timeoutMs);
  await ctx.addCookies([{ name: "sd_session", value: session.token, url: o.target }]);
  return ctx;
}

/** Runs the writers until the run stops; their timings go to `record`. */
export async function runWriters(kit: Kit, o: WriterOptions): Promise<void> {
  if (o.count < 1) return;
  const browser = await chromium.launch();
  try {
    await Promise.all(
      Array.from({ length: o.count }, async (_, w) => {
        const requester = o.people.requesters[w % o.people.requesters.length];
        const tech = o.people.technicians[w % o.people.technicians.length];
        const portal = await (await signedInContext(browser, kit, o, requester)).newPage();
        const desk = await (await signedInContext(browser, kit, o, tech)).newPage();
        const open = await kit.requestNumbersFor("technician", tech.id, true);
        await sleep(Math.random() * o.thinkMs);
        let failures = 0;
        for (let n = 0; !o.stopped(); n++) {
          const flow = n % 2 === 0 ? RAISE_FLOW : NOTE_FLOW;
          const started = performance.now();
          try {
            if (flow === RAISE_FLOW) {
              await portal.goto(`${o.target}/portal`);
              const href = await portal.getByRole("link", { name: /^Something not working/ }).getAttribute("href");
              if (!href) throw new Error('The portal home has no "Something not working" tile.');
              await portal.goto(`${o.target}${href}`);
              await portal.getByLabel("Subject *").fill(`LOAD writer ${o.runId} w${w} n${n}: screen flickers`);
              await portal.getByRole("button", { name: "Submit request" }).click();
              await portal.getByText(/your request .* has been received/).waitFor();
            } else {
              if (!open.length) throw new Error("There is no open request in the Load test group to add a note to.");
              const text = `LOAD writer ${o.runId} w${w} n${n}: checked the logs, nothing yet.`;
              await desk.goto(`${o.target}/requests/${open[n % open.length]}`);
              await desk.getByRole("link", { name: "Reply all", exact: true }).click();
              // The reply form (a request page can hold other forms with a Message box).
              const composer = desk.locator("form").filter({ has: desk.getByLabel("Add a note") }).first();
              await composer.getByLabel("Add a note").check();
              await composer.getByLabel("Message").fill(text);
              await composer.getByRole("button", { name: "Send" }).click();
              await desk.getByText(text).first().waitFor();
            }
            o.record(flow, performance.now() - started, null);
          } catch (e) {
            o.record(flow, performance.now() - started, short(e));
            // The first few say why; after that the report's counts tell the rest.
            if (++failures <= 3) o.log(`  writer ${w + 1}: "${flow}" failed: ${short(e)}`);
          }
          // A person reads and types before the next action.
          const pause = o.thinkMs * (0.5 + Math.random());
          for (const until = Date.now() + pause; Date.now() < until && !o.stopped(); ) await sleep(Math.min(500, until - Date.now()));
        }
      }),
    );
  } finally {
    await browser.close();
  }
}
