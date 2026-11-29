/**
 * Write plans for live LEAP sessions: built from reads, approved by hash,
 * replayed exactly.
 *
 * A plan lists, per step, the frames to send and the frames that restore
 * what they change, all computed from the state read at plan time and
 * recorded in the plan as `pre`. A run sends nothing unless the plan file's
 * SHA-256 matches the approval given, the live state still equals `pre`, and
 * the write guard allows each frame. Every frame it can send, restores
 * included, is in the approved file.
 */
import { createHash } from "node:crypto";
import { isJsonObject, isNumber, type JsonValue } from "./data-values";
import { checkEcho } from "./echo-guard";
import { type Frame, refusal, type Scope } from "./write-guard";

export type StepKind = "echo" | "zone-level";

export type Step = {
  kind: StepKind;
  /** The resource the step changes. */
  target: string;
  /** Read before and after, compared against `pre`. */
  readUrl: string;
  frames: Frame[];
  restore: Frame[];
};

export type Plan = {
  area: string;
  zones: readonly string[];
  /** `[url, body]` read at plan time, one per step's `readUrl`. */
  pre: [string, JsonValue][];
  steps: Step[];
  /** Steps the write guard would refuse, left out with the reason. */
  skipped: { target: string; reason: string }[];
};

/**
 * Types an echo step may touch. Scene programming is not among them, and
 * neither is `device`: an echo is not always inert (an identical `/link/{id}`
 * body started an RF channel update, see leap-sweep.ts), and a device write
 * is the likeliest to kick off a reconfiguration.
 */
const ECHO_TYPES = [
  "area",
  "zone",
  "controlstation",
  "buttongroup",
  "button",
  "led",
];
const FADE = "00:00:01";

/** Level to move to: 20 away from `level`, staying inside 0-100. */
export function nudge(level: number): number {
  return level >= 50 ? level - 20 : level + 20;
}

function zoneCommand(zone: string, level: number): Frame {
  return {
    type: "CreateRequest",
    url: `${zone}/commandprocessor`,
    body: {
      Command: {
        CommandType: "GoToDimmedLevel",
        DimmedLevelParameters: { Level: level, FadeTime: FADE },
      },
    },
  };
}

/** The Level in a `{ZoneStatus: {Level}}` body, if there is one. */
export function zoneLevel(body: JsonValue): number | undefined {
  const status = isJsonObject(body) ? (body.ZoneStatus ?? null) : null;
  const level = isJsonObject(status) ? (status.Level ?? null) : null;
  return isNumber(level) ? level : undefined;
}

/** The first in-scope href of each echo type, in sorted order. */
function echoTargets(scope: Scope): string[] {
  const sorted = [...scope.hrefs].sort();
  return ECHO_TYPES.flatMap((type) => {
    const target = sorted.find((h) => h.startsWith(`/${type}/`));
    return target ? [target] : [];
  });
}

/** Every URL `buildPlan` needs a read of. */
export function planReads(scope: Scope, zones: readonly string[]): string[] {
  return [...echoTargets(scope), ...zones.map((z) => `${z}/status`)];
}

/**
 * Build a plan from reads already taken. `reads` maps a URL to its 200
 * body; the builder only uses what it is given, so it never touches I/O.
 * One echo per resource type in scope (the first in sorted order), and one
 * level-and-back per pinned zone.
 */
export function buildPlan(
  scope: Scope,
  zones: readonly string[],
  reads: ReadonlyMap<string, JsonValue>,
  deny: readonly string[] = [],
): Plan {
  const steps: Step[] = [];
  const pre: [string, JsonValue][] = [];
  const take = (url: string): JsonValue => {
    const body = reads.get(url);
    if (body === undefined) throw new Error(`no read for ${url}`);
    pre.push([url, body]);
    return body;
  };

  for (const target of echoTargets(scope)) {
    const body = take(target);
    const frame: Frame = { type: "UpdateRequest", url: target, body };
    steps.push({
      kind: "echo",
      target,
      readUrl: target,
      frames: [frame],
      restore: [frame],
    });
  }

  for (const zone of zones) {
    const readUrl = `${zone}/status`;
    const level = zoneLevel(take(readUrl));
    if (level === undefined) throw new Error(`${readUrl} has no Level`);
    steps.push({
      kind: "zone-level",
      target: zone,
      readUrl,
      frames: [zoneCommand(zone, nudge(level))],
      restore: [zoneCommand(zone, level)],
    });
  }

  // Apply the guard now, so an approved plan never holds a step the run
  // would refuse (an echo body can name a parent area or a programming
  // model outside what may be written).
  const kept: Step[] = [];
  const skipped: Plan["skipped"] = [];
  for (const step of steps) {
    const why = [...step.frames, ...step.restore]
      .map((f) => refusal(f, { scope, deny }))
      .find((r) => r !== null);
    if (why) skipped.push({ target: step.target, reason: why });
    else kept.push(step);
  }
  const used = new Set(kept.map((s) => s.readUrl));
  return {
    area: scope.area,
    zones,
    pre: pre.filter(([url]) => used.has(url)),
    steps: kept,
    skipped,
  };
}

/** Hex SHA-256 of the plan file's exact bytes: the approval token. */
export function planHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Every frame a run of this plan may send, restores included. */
export function approvedFrames(plan: Plan): Frame[] {
  return plan.steps.flatMap((s) => [...s.frames, ...s.restore]);
}

/**
 * Compare a fresh read with the plan's `pre`. A zone status compares Level
 * only (its StatusAccuracy and lock state can move on their own); anything
 * else compares whole. Returns why they differ, or null.
 */
export function drift(
  url: string,
  before: JsonValue,
  now: JsonValue,
): string | null {
  if (url.endsWith("/status")) {
    const a = zoneLevel(before);
    const b = zoneLevel(now);
    return a === b ? null : `${url}: Level ${a} -> ${b}`;
  }
  const verdict = checkEcho(before, now);
  return verdict.moved ? `${url}: ${verdict.reason}` : null;
}
