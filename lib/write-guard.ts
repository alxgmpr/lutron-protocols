/**
 * Write guard for live LEAP processors.
 *
 * Every CreateRequest / UpdateRequest / DeleteRequest to a live home goes
 * through `GuardedConnection.write`, which refuses a frame unless ALL hold:
 *
 *   1. writes were enabled when the connection was built (default: off);
 *   2. every `/resource/<id>` in the URL and every `href` in the body is in
 *      the scope resolved from ONE area by reads alone (`resolveScope`), and
 *      none is a denied area;
 *   3. a command processor is a zone's: a device, button or area command
 *      can fire programming that reaches zones outside the scope;
 *   4. scene programming (presets, area scenes, programming models, any
 *      `...assignment`) is touched only with `allowScenes`;
 *   5. `confirm(frame)` returns true for that exact frame.
 *
 * The scope is the area, its zones, its control stations, their devices and
 * what those devices' button groups expose. A keypad in the area may be
 * programmed against zones elsewhere, which is why rule 2 checks body hrefs
 * and rule 3 refuses button and device commands outright.
 */
import { createInterface } from "node:readline/promises";
import {
  isJsonObject,
  isString,
  type JsonObject,
  type JsonValue,
} from "./data-values";
import type { LeapConnection } from "./leap-client";

export type WriteType = "CreateRequest" | "UpdateRequest" | "DeleteRequest";
export type Frame = { type: WriteType; url: string; body?: JsonValue };
export type Confirm = (frame: Frame) => boolean | Promise<boolean>;

export type Scope = {
  area: string;
  /** `/resource/<id>` hrefs a write may name. */
  hrefs: ReadonlySet<string>;
};

export type GuardOptions = {
  scope: Scope;
  /** Area hrefs that may never appear in a write, in scope or not. */
  deny: readonly string[];
  allowScenes?: boolean;
  confirm: Confirm;
};

const WRITE_TYPES: ReadonlySet<string> = new Set([
  "CreateRequest",
  "UpdateRequest",
  "DeleteRequest",
]);
const HREF = /\/([a-z]+)\/(\d+)/g;
const SCENE_TYPES = /^(areascene|preset|programmingmodel|[a-z]+assignment)$/;

function hrefsIn(text: string): string[] {
  return [...text.matchAll(HREF)].map((m) => `/${m[1]}/${m[2]}`);
}

function bodyHrefs(body: JsonValue | undefined): string[] {
  const out: string[] = [];
  const visit = (node: JsonValue): void => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (isJsonObject(node)) {
      for (const [k, v] of Object.entries(node)) {
        if (k === "href" && isString(v)) out.push(...hrefsIn(v));
        else visit(v);
      }
    }
  };
  if (body !== undefined) visit(body);
  return out;
}

/** Why `frame` is refused, or null if the scope rules allow it. */
export function refusal(
  frame: Frame,
  opts: Omit<GuardOptions, "confirm">,
): string | null {
  if (!WRITE_TYPES.has(frame.type)) return `${frame.type} is not a write`;
  const path = frame.url.split("?")[0] ?? "";
  const urlRefs = hrefsIn(path);
  const refs = [...urlRefs, ...bodyHrefs(frame.body)];
  if (refs.length === 0) return `${frame.url} names no resource`;
  for (const ref of refs) {
    if (opts.deny.includes(ref)) return `${ref} is a denied area`;
    if (!opts.scope.hrefs.has(ref))
      return `${ref} is outside ${opts.scope.area}`;
    const type = ref.split("/")[1] ?? "";
    if (SCENE_TYPES.test(type) && !opts.allowScenes) {
      return `${ref} is scene programming; allowScenes is off`;
    }
  }
  // An id-less URL (`/countdowntimer`) is a create in a collection; only its
  // body places it, so it needs at least one in-scope body href. Checked above.
  if (path.endsWith("/commandprocessor")) {
    const owner = urlRefs.at(-1)?.split("/")[1];
    if (owner !== "zone") return `only zone command processors, not ${owner}`;
  }
  for (const seg of path.split("/")) {
    if (SCENE_TYPES.test(seg) && !opts.allowScenes) {
      return `${path} is scene programming; allowScenes is off`;
    }
  }
  return null;
}

/**
 * Resolve an area's scope with ReadRequests only. Throws if the area is
 * denied or is not a leaf (a parent area would pull in its children).
 *
 * `zones`, when given, pins the zones: only those stay in scope, and each
 * must be one of the area's own. An area can hold a zone that must never be
 * driven even though it is filed there, so a live run should always pin.
 */
export async function resolveScope(
  conn: Pick<LeapConnection, "send">,
  area: string,
  deny: readonly string[],
  zones?: readonly string[],
): Promise<Scope> {
  if (deny.includes(area)) throw new Error(`${area} is a denied area`);
  const read = async (url: string): Promise<JsonValue | undefined> => {
    const r = await conn.send("ReadRequest", url);
    const status = String(r?.Header?.StatusCode ?? "");
    if (status.startsWith("204")) return undefined;
    if (!status.startsWith("200")) throw new Error(`${url}: ${status}`);
    // SAFETY: Body is parsed JSON straight off the LEAP socket.
    return r.Body as JsonValue;
  };
  const self = (await read(area)) ?? null;
  const selfArea = isJsonObject(self) ? (self.Area ?? null) : null;
  if (!isJsonObject(selfArea) || selfArea.IsLeaf !== true) {
    throw new Error(`${area} is not a leaf area`);
  }

  // Each read contributes only the types it owns. A keypad's button groups
  // can reference zones in other areas, so zones come from the area's own
  // zone list and nowhere else.
  const hrefs = new Set<string>([area]);
  const collect = (body: JsonValue | undefined, types: string[]) => {
    for (const ref of bodyHrefs(body)) {
      if (types.includes(ref.split("/")[1] ?? "")) hrefs.add(ref);
    }
  };
  collect(await read(`${area}/associatedzone`), ["zone"]);
  collect(await read(`${area}/associatedcontrolstation`), [
    "controlstation",
    "device",
  ]);
  collect(await read(`${area}/areascene`), ["areascene", "preset"]);
  for (const device of [...hrefs].filter((h) => h.startsWith("/device/"))) {
    collect(await read(`${device}/buttongroup/expanded`), [
      "buttongroup",
      "button",
      "led",
      "programmingmodel",
      "preset",
    ]);
  }
  if (zones) {
    for (const zone of zones) {
      if (!hrefs.has(zone)) throw new Error(`${zone} is not in ${area}`);
    }
    for (const ref of [...hrefs]) {
      if (ref.startsWith("/zone/") && !zones.includes(ref)) hrefs.delete(ref);
    }
  }
  for (const ref of hrefs) {
    if (deny.includes(ref)) throw new Error(`scope reached denied ${ref}`);
  }
  return { area, hrefs };
}

/** Ask on the terminal. Refuses outright when there is no TTY. */
export const ttyConfirm: Confirm = async (frame) => {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `SEND ${frame.type} ${frame.url} ${JSON.stringify(frame.body ?? null)} ? [y/N] `,
    );
    return answer.trim().toLowerCase() === "y";
  } finally {
    rl.close();
  }
};

const canonical = (frame: Frame): string =>
  JSON.stringify([frame.type, frame.url, frame.body ?? null]);

/**
 * Confirm only frames listed, byte for byte, in a plan approved in advance.
 * Each listed frame may be sent once.
 */
export function planConfirm(plan: readonly Frame[]): Confirm {
  const remaining = plan.map(canonical);
  return (frame) => {
    const i = remaining.indexOf(canonical(frame));
    if (i < 0) return false;
    remaining.splice(i, 1);
    return true;
  };
}

export class WriteRefused extends Error {}

/** Reads pass through; writes go through every rule above. */
export class GuardedConnection {
  constructor(
    private readonly conn: Pick<LeapConnection, "send">,
    private readonly opts: GuardOptions | null,
  ) {}

  read(url: string, header?: JsonObject): Promise<any> {
    return this.conn.send("ReadRequest", url, undefined, 10000, header);
  }

  subscribe(url: string): Promise<any> {
    return this.conn.send("SubscribeRequest", url);
  }

  async write(frame: Frame): Promise<any> {
    if (!this.opts) throw new WriteRefused("writes are disabled");
    const why = refusal(frame, this.opts);
    if (why) throw new WriteRefused(why);
    if (!(await this.opts.confirm(frame))) {
      throw new WriteRefused(`not confirmed: ${frame.type} ${frame.url}`);
    }
    return this.conn.send(frame.type, frame.url, frame.body);
  }
}
