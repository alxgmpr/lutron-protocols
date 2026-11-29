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
import { assertVerbAllowed } from "../../lib/echo-guard";
import { LeapConnection } from "../../lib/leap-client";

const PAGE = 2;
const MAX_PAGES = 60;
const PACE_MS = 150;

type Frame = {
  request: { url: string; header?: Record<string, unknown> };
  response: { header: Record<string, unknown>; body?: unknown } | { error: string };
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
export const QUERY_BASES: Record<string, string[]> = {
  "/device": ["SerialNumber:0"],
  "/device/status": [
    "Device.href:/device/{device}",
    'Device.href:"/device/{device}"',
  ],
  "/device/status/expanded": ['Device.href:"/device/{device}"'],
  "/dailyschedule": ['ScheduleType:"DayOfWeek"'],
  "/timeclockevent": ["ScheduleType:DayOfWeek", 'ScheduleType:"DayOfWeek"'],
  "/link/{link}/associatedlinknode/expanded": ["SerialNumber:0"],
  "/service": ['Type:"BACnet"'],
  "/system/emergencysettings": ['ZoneTypeGroup.href:"/zonetypegroup/1"'],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const [host, out] = process.argv.slice(2);
  if (!host || !out) throw new Error("usage: leap-paging-probe <host> <out.json>");
  const conn = new LeapConnection({ host });
  await conn.connect();
  const frames: Frame[] = [];

  const read = async (url: string, header?: Record<string, unknown>) => {
    assertVerbAllowed("GET");
    let response: Frame["response"];
    try {
      const r = await conn.send("ReadRequest", url, undefined, 10000, header);
      const { ClientTag: _tag, ...h } = r?.Header ?? {};
      response = { header: h, body: r?.Body };
    } catch (err) {
      response = { error: err instanceof Error ? err.message : String(err) };
    }
    frames.push({ request: { url, ...(header ? { header } : {}) }, response });
    await sleep(PACE_MS);
    return response;
  };

  // Live ids for the templated bases, from plain reads.
  const first = (body: unknown, key: string): string | undefined => {
    const list = Object.values((body ?? {}) as Record<string, unknown>)[0];
    const href = Array.isArray(list) ? (list[0] as { href?: string })?.href : undefined;
    return href?.match(new RegExp(`/${key}/(\\d+)`))?.[1];
  };
  const ids: Record<string, string | undefined> = {};
  const areas = await read("/area");
  ids.root = first("header" in areas ? areas.body : undefined, "area");
  const links = await read("/link");
  ids.link = first("header" in links ? links.body : undefined, "link");
  const devs = await read("/device/status");
  ids.device = first("header" in devs ? devs.body : undefined, "device");
  const lcs = await read("/loadcontrollerstatus");
  ids.lc = first("header" in lcs ? lcs.body : undefined, "loadcontroller");
  const fill = (t: string) =>
    t.replace(/\{(\w+)\}/g, (_, k) => ids[k] ?? "0");

  for (const base of PAGED_BASES) {
    const url = fill(base);
    await read(url);
    let token: unknown;
    for (let page = 0; page < MAX_PAGES; page++) {
      const paging: Record<string, unknown> = { MaxResultCount: PAGE };
      if (token) paging.ContinuationToken = token;
      const r = await read(url, { Paging: paging });
      token = "header" in r ? (r.header.Paging as { ContinuationToken?: unknown })?.ContinuationToken : undefined;
      if (!token) break;
    }
  }

  for (const [base, keys] of Object.entries(QUERY_BASES)) {
    const url = fill(base);
    await read(`${url}?where=NotAField:1`);
    for (const key of keys) await read(`${url}?where=${fill(key)}`);
  }

  conn.close();
  writeFileSync(out, `${JSON.stringify({ host: "<host>", frames }, null, 2)}\n`);
  console.log(`${frames.length} frames -> ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
