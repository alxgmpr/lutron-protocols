#!/usr/bin/env npx tsx
/**
 * Paging and ?where= query probe — read-only.
 *
 *   npx tsx tools/leap/leap-paging-probe.ts <host> <out.json>
 *
 * The firmware route table's `...WithExplicitPaging` / `...QueryString...`
 * identifiers are not URL segments. Paging is a request header,
 * `Header.Paging.MaxResultCount`, answered with
 * `Header.Paging.ContinuationToken` until the last page; queries are
 * `?where=Field:value` on the base collection. This records, per base
 * collection: a plain read, a 2-item page walked to the end, and for query
 * bases a bogus `where` key (its 400 names the rule) plus known keys.
 *
 * ReadRequest only, each gated by assertVerbAllowed("GET").
 */
import { writeFileSync } from "node:fs";
import {
  isJsonObject,
  isString,
  type JsonObject,
  type JsonValue,
} from "../../lib/data-values";
import { assertVerbAllowed } from "../../lib/echo-guard";
import { LeapConnection } from "../../lib/leap-client";

const PAGE = 2;
const MAX_PAGES = 60;
const PACE_MS = 150;

type Response = { header: JsonObject; body: JsonValue } | { error: string };
type Frame = {
  request: { url: string; header?: JsonObject };
  response: Response;
};

export const PAGED_BASES = [
  "/area",
  "/area/{root}/childarea/areascene",
  "/deviceavailabilitystatus",
  "/devicebatterystatusstatus",
  "/device/status/expanded",
  "/link/{link}/associatedlinknode/expanded",
  "/loadcontrollerstatus",
  "/naturallightoptimization",
  "/rentablespace",
  "/rentablespaceassociatedarea",
  "/rentablespacestatus",
  "/timeclock",
  "/timeclock/status",
  "/timeclockevent",
  "/zone/status",
];

// String values are double-quoted (unquoted ones answer "Unable to parse
// URL"); numbers are bare. Each base gets the unquoted form too, as a check.
export const QUERY_BASES: ReadonlyMap<string, readonly string[]> = new Map([
  ["/device", ["SerialNumber:0"]],
  [
    "/device/status",
    ["Device.href:/device/{device}", 'Device.href:"/device/{device}"'],
  ],
  ["/device/status/expanded", ['Device.href:"/device/{device}"']],
  ["/dailyschedule", ['ScheduleType:"DayOfWeek"']],
  ["/timeclockevent", ["ScheduleType:DayOfWeek", 'ScheduleType:"DayOfWeek"']],
  ["/link/{link}/associatedlinknode/expanded", ["SerialNumber:0"]],
  ["/service", ['Type:"BACnet"']],
  ["/system/emergencysettings", ['ZoneTypeGroup.href:"/zonetypegroup/1"']],
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const [host, out] = process.argv.slice(2);
  if (!host || !out)
    throw new Error("usage: leap-paging-probe <host> <out.json>");
  const conn = new LeapConnection({ host });
  await conn.connect();
  const frames: Frame[] = [];

  const read = async (url: string, header?: JsonObject): Promise<Response> => {
    assertVerbAllowed("GET");
    let response: Response;
    try {
      const r = await conn.send("ReadRequest", url, undefined, 10000, header);
      const { ClientTag: _tag, ...h }: JsonObject = r?.Header ?? {};
      // SAFETY: Body is parsed JSON straight off the LEAP socket.
      response = { header: h, body: (r?.Body ?? null) as JsonValue };
    } catch (err) {
      response = { error: err instanceof Error ? err.message : String(err) };
    }
    frames.push({ request: header ? { url, header } : { url }, response });
    await sleep(PACE_MS);
    return response;
  };

  // Live ids for the templated bases: the first href of a plain read's list.
  const firstId = async (url: string, key: string): Promise<string> => {
    const r = await read(url);
    const body = "body" in r && isJsonObject(r.body) ? r.body : {};
    const list = Object.values(body)[0];
    const item = Array.isArray(list) ? (list[0] ?? null) : null;
    const href = isJsonObject(item) && isString(item.href) ? item.href : "";
    return href.match(new RegExp(`/${key}/(\\d+)`))?.[1] ?? "0";
  };
  const ids = new Map([
    ["root", await firstId("/area", "area")],
    ["link", await firstId("/link", "link")],
    ["device", await firstId("/device/status", "device")],
    ["lc", await firstId("/loadcontrollerstatus", "loadcontroller")],
  ]);
  const fill = (t: string) =>
    t.replace(/\{(\w+)\}/g, (_, k: string) => ids.get(k) ?? "0");

  for (const base of PAGED_BASES) {
    const url = fill(base);
    await read(url);
    let token: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const paging: JsonObject = token
        ? { MaxResultCount: PAGE, ContinuationToken: token }
        : { MaxResultCount: PAGE };
      const r = await read(url, { Paging: paging });
      const reply = "header" in r ? (r.header.Paging ?? null) : null;
      token =
        isJsonObject(reply) && isString(reply.ContinuationToken)
          ? reply.ContinuationToken
          : undefined;
      if (!token) break;
    }
  }

  for (const [base, keys] of QUERY_BASES) {
    const url = fill(base);
    await read(`${url}?where=NotAField:1`);
    for (const key of keys) await read(`${url}?where=${fill(key)}`);
  }

  conn.close();
  writeFileSync(
    out,
    `${JSON.stringify({ host: "<host>", frames }, null, 2)}\n`,
  );
  console.log(`${frames.length} frames -> ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
