#!/usr/bin/env npx tsx
/**
 * Office-only write probe for the live RA3, in two separate steps.
 *
 *   npx tsx tools/leap/leap-write-probe.ts plan <host> <plan.json> [echo|golevel-led]
 *   npx tsx tools/leap/leap-write-probe.ts run <host> <plan.json> <hash> <out.json>
 *
 * `plan` only reads. It resolves OFFICE_SCOPE, reads the state each step
 * starts from, writes the plan, and prints every frame plus the plan's
 * SHA-256. Nothing is sent until a person has read that and approved it.
 *
 * `run` refuses to start unless the file still hashes to the approved value,
 * every frame in it passes the write guard, and the live state still equals
 * the plan's `pre`. It then runs each step, reads back, restores, and checks
 * the state matches `pre` again. An echo that moves anything, or a restore
 * that does not land, stops the run after restoring.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { JsonObject, JsonValue } from "../../lib/data-values";
import { LeapConnection } from "../../lib/leap-client";
import {
  GuardedConnection,
  planConfirm,
  refusal,
  resolveScope,
} from "../../lib/write-guard";
import {
  approvedFrames,
  buildPlan,
  drift,
  PLAN_SETS,
  type Plan,
  type PlanSet,
  planHash,
  planReads,
} from "../../lib/write-plan";
import { OFFICE_SCOPE } from "./office-scope";

const SETTLE_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Reply = { header: JsonObject; body: JsonValue };

function reply(
  r: { Header?: JsonObject; Body?: JsonValue } | undefined,
): Reply {
  const { ClientTag: _tag, ...header } = r?.Header ?? {};
  return { header, body: r?.Body ?? null };
}

async function readBody(
  conn: GuardedConnection,
  url: string,
): Promise<JsonValue> {
  const r = reply(await conn.read(url));
  if (!String(r.header.StatusCode ?? "").startsWith("200")) {
    throw new Error(`${url}: ${String(r.header.StatusCode)}`);
  }
  return r.body;
}

async function plan(host: string, out: string, set: PlanSet): Promise<void> {
  const raw = new LeapConnection({ host });
  await raw.connect();
  try {
    const conn = new GuardedConnection(raw, null);
    const { area, deny, zones } = OFFICE_SCOPE;
    const scope = await resolveScope(raw, area, deny, zones);
    const reads = new Map<string, JsonValue>();
    for (const url of planReads(scope, zones, set)) {
      reads.set(url, await readBody(conn, url));
    }
    const p = buildPlan(scope, zones, reads, deny, set);
    const text = `${JSON.stringify(p, null, 2)}\n`;
    writeFileSync(out, text);
    for (const step of p.steps) {
      console.log(`\n[${step.kind}] ${step.target}`);
      for (const f of step.frames)
        console.log(`  send    ${f.type} ${f.url} ${JSON.stringify(f.body)}`);
      for (const f of step.restore)
        console.log(`  restore ${f.type} ${f.url} ${JSON.stringify(f.body)}`);
    }
    for (const s of p.skipped)
      console.log(`\n[skipped] ${s.target}: ${s.reason}`);
    console.log(
      `\n${p.steps.length} steps -> ${out}\nsha256 ${planHash(text)}`,
    );
  } finally {
    raw.close();
  }
}

async function run(
  host: string,
  file: string,
  approval: string,
  out: string,
): Promise<void> {
  const text = readFileSync(file, "utf8");
  if (planHash(text) !== approval)
    throw new Error("plan does not match the approved hash");
  const p: Plan = JSON.parse(text);

  const raw = new LeapConnection({ host });
  await raw.connect();
  const log: JsonObject[] = [];
  try {
    const { area, deny, zones } = OFFICE_SCOPE;
    const scope = await resolveScope(raw, area, deny, zones);
    // Every frame is checked before the first one is sent.
    for (const f of approvedFrames(p)) {
      const why = refusal(f, { scope, deny });
      if (why) throw new Error(`plan frame refused: ${why}`);
    }
    const conn = new GuardedConnection(raw, {
      scope,
      deny,
      confirm: planConfirm(approvedFrames(p)),
    });
    const pre = new Map(p.pre);
    for (const [url, before] of pre) {
      const why = drift(url, before, await readBody(conn, url));
      if (why) throw new Error(`state moved since planning: ${why}`);
    }

    for (const step of p.steps) {
      const before = pre.get(step.readUrl) ?? null;
      const sent: JsonValue[] = [];
      let restored = false;
      let logged = false;
      const restore = async (): Promise<void> => {
        for (const f of step.restore) {
          sent.push({ restore: f, reply: reply(await conn.write(f)) });
        }
        restored = true;
        await sleep(SETTLE_MS);
      };
      try {
        for (const f of step.frames) {
          sent.push({ frame: f, reply: reply(await conn.write(f)) });
        }
        await sleep(SETTLE_MS);
        const after = await readBody(conn, step.readUrl);
        const moved = drift(step.readUrl, before, after);
        // A move always restores; an echo restores only if it moved.
        if (step.kind !== "echo" || moved) await restore();
        const final = await readBody(conn, step.readUrl);
        const left = drift(step.readUrl, before, final);
        log.push({ kind: step.kind, target: step.target, sent, after, final });
        logged = true;
        console.log(
          `[${step.kind}] ${step.target}: ${moved ?? "no change"}${restored ? ", restored" : ""}`,
        );
        if (left) throw new Error(`restore did not land: ${left}`);
        if (step.kind === "echo" && moved)
          throw new Error(`echo moved state: ${moved}`);
      } catch (err) {
        if (!restored) await restore();
        if (!logged) {
          log.push({
            kind: step.kind,
            target: step.target,
            sent,
            error: String(err),
          });
        }
        throw err;
      }
    }
  } finally {
    raw.close();
    writeFileSync(
      out,
      `${JSON.stringify({ host: "<host>", steps: log }, null, 2)}\n`,
    );
    console.log(`${log.length} step records -> ${out}`);
  }
}

const [cmd, host, a, b, c] = process.argv.slice(2);
const set = PLAN_SETS.find((s) => s === (b ?? "echo"));
const main =
  cmd === "plan" && host && a && set
    ? plan(host, a, set)
    : cmd === "run" && host && a && b && c
      ? run(host, a, b, c)
      : Promise.reject(
          new Error(
            "usage: plan <host> <plan.json> [echo|golevel-led] | run <host> <plan.json> <sha256> <out.json>",
          ),
        );
main.catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
