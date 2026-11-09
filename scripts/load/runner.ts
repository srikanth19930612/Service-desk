// Phase 167: the reading side of a load test, plus mail coming in. Each simulated person signs in
// with a session the kit opens, then opens pages one after another with a pause in between, the
// way someone at a desk does. The ramp adds people step by step; the mail feeder puts test mails
// in the incoming queue at a steady rate for the copy's worker to turn into requests.
import { performance } from "node:perf_hooks";
import { isTechnician, nextPage, pageProblem, stats, thinkMs as pause, type LoadRole, type MailResult, type Sample, type StepPlan } from "../../src/lib/load/plan";
import { runWriters } from "./writers";

type Kit = typeof import("../../src/lib/load/kit");

export type RunOptions = {
  target: string;
  steps: StepPlan[];
  thinkMs: number;
  technicianShare: number;
  mailPerMinute: number;
  writers: number;
  timeoutMs: number;
  drainSeconds: number;
  log: (line: string) => void;
};

export type RunOutput = { runId: string; samples: Sample[]; mail: MailResult | null };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const short = (e: unknown) => {
  const err = e as { name?: string; message?: string; cause?: { code?: string } };
  if (err?.name === "TimeoutError") return "timed out";
  return (err?.cause?.code ?? err?.message ?? String(e)).slice(0, 160);
};

/** Opens one page as a browser would on arrival; never follows a redirect (see pageProblem). */
async function openPage(target: string, path: string, token: string, timeoutMs: number): Promise<{ ms: number; error: string | null }> {
  const started = performance.now();
  try {
    const res = await fetch(`${target}${path}`, {
      redirect: "manual",
      headers: { cookie: `sd_session=${token}`, accept: "text/html", "user-agent": "ServiceDesk load test" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.text();
    return { ms: performance.now() - started, error: pageProblem(res.status, res.headers.get("location"), body) };
  } catch (e) {
    return { ms: performance.now() - started, error: short(e) };
  }
}

export async function runLoad(kit: Kit, o: RunOptions): Promise<RunOutput> {
  const runId = new Date().toISOString().replace(/\D/g, "").slice(2, 14);
  const people = await kit.loadPeople();
  if (!people.technicians.length || !people.requesters.length) throw new Error("The copy has no load test people yet: run `npm run load -- prepare` first.");

  const samples: Sample[] = [];
  const sessionIds: string[] = [];
  let step = 0;
  let stopped = false;
  const counts: Record<LoadRole, number> = { technician: 0, requester: 0 };

  async function person(index: number) {
    const role: LoadRole = isTechnician(index, o.technicianShare) ? "technician" : "requester";
    const pool = role === "technician" ? people.technicians : people.requesters;
    // More people than the kit made: someone has a second window open, with its own session.
    const who = pool[counts[role]++ % pool.length];
    const session = await kit.openLoadSession(who.id);
    sessionIds.push(session.id);
    const ctx = { requestNumbers: await kit.requestNumbersFor(role, who.id), words: kit.LOAD_WORDS };
    // Arrivals spread over the first pause, not all in the same second.
    await sleep(Math.random() * o.thinkMs);
    while (!stopped) {
      const page = nextPage(role, ctx, Math.random);
      const at = step;
      const { ms, error } = await openPage(o.target, page.path, session.token, o.timeoutMs);
      if (stopped) break;
      samples.push({ step: at, role, page: page.name, ms, error });
      const wait = pause(o.thinkMs, Math.random);
      for (const until = Date.now() + wait; Date.now() < until && !stopped; ) await sleep(Math.min(500, until - Date.now()));
    }
  }

  let mailSeq = 0;
  async function mailFeeder() {
    if (o.mailPerMinute <= 0) return;
    const every = 60_000 / o.mailPerMinute;
    for (let next = Date.now(); !stopped; next += every) {
      const from = people.requesters[mailSeq % people.requesters.length];
      try {
        await kit.injectTestMail(runId, mailSeq++, from);
      } catch (e) {
        o.log(`  mail ${mailSeq}: could not be queued: ${short(e)}`);
      }
      while (Date.now() < next + every && !stopped) await sleep(Math.min(500, next + every - Date.now()));
    }
  }

  const running: Promise<void>[] = [];
  const writerSamples: Sample[] = [];
  try {
    running.push(mailFeeder());
    if (o.writers > 0) {
      running.push(
        runWriters(kit, {
          target: o.target,
          count: o.writers,
          runId,
          thinkMs: o.thinkMs,
          timeoutMs: o.timeoutMs,
          people,
          stopped: () => stopped,
          record: (flow, ms, error) => writerSamples.push({ step, role: "writer", page: flow, ms, error }),
          sessionIds,
          log: o.log,
        }),
      );
    }
    let started = 0;
    for (let i = 0; i < o.steps.length; i++) {
      step = i;
      const s = o.steps[i];
      while (started < s.people) running.push(person(started++));
      o.log(`Step ${i + 1} of ${o.steps.length}: ${s.people} people for ${s.seconds} s.`);
      for (let t = 0; t < s.seconds; t += 10) {
        await sleep(Math.min(10, s.seconds - t) * 1000);
        const now = stats(samples.filter((x) => x.step === i));
        o.log(`  ${Math.min(s.seconds, t + 10)} s: ${now.count} pages, ${now.errors} failed, 95 in 100 within ${Math.round(now.p95)} ms.`);
      }
    }
  } finally {
    stopped = true;
    const ended = await Promise.allSettled(running);
    for (const r of ended) if (r.status === "rejected") o.log(`  stopped with an error: ${short(r.reason)}`);
    await kit.closeLoadSessions(sessionIds);
  }

  let mail: MailResult | null = null;
  if (o.mailPerMinute > 0) {
    // The worker picks mail up once a minute: wait for the last ones before measuring.
    o.log(`Waiting up to ${o.drainSeconds} s for the worker to take in the last test mails...`);
    for (const until = Date.now() + o.drainSeconds * 1000; ; ) {
      mail = await kit.testMailResult(runId);
      if (!mail.pending || Date.now() >= until) break;
      await sleep(5000);
    }
  }
  return { runId, samples: [...samples, ...writerSamples], mail };
}
