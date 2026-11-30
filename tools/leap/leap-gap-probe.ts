#!/usr/bin/env npx tsx
/**
 * Read-only probe of routes pylutron-caseta uses that leap-api's spec lacks.
 *
 *   npx tsx tools/leap/leap-gap-probe.ts <host> <out.json>
 *
 * ReadRequest and SubscribeRequest only, through a GuardedConnection with
 * writes disabled. Checks, in order:
 *
 *   1. `/device?where=IsThisDevice:true|false`
 *   2. `/server`, then `/server/{n}/id` for each listed server and one unused n
 *   3. `/system/away/1` and `/system/away/1/status`
 *   4. SubscribeRequest `/button/{id}/status/event` on each office button,
 *      then a quiet listen (no presses) recording anything pushed
 *   5. SubscribeRequest `/system/away/1/status`
 *   6. ReadRequest `/button/{id}/commandprocessor` (one office button and an
 *      unused id), beside `/zone/{id}/commandprocessor` as the baseline. A
 *      ReadRequest carries no Command; the owner approved sending it.
 */
import { writeFileSync } from "node:fs";
import {
  isJsonObject,
  isString,
  type JsonObject,
  type JsonValue,
} from "../../lib/data-values";
import { LeapConnection } from "../../lib/leap-client";
import { GuardedConnection, resolveScope } from "../../lib/write-guard";
import { OFFICE_SCOPE } from "./office-scope";

const LISTEN_MS = 10000;
const PACE_MS = 150;
const UNUSED_ID = "999999";

type Response = { header: JsonObject; body: JsonValue } | { error: string };
type Frame = { check: number; type: string; url: string; response: Response };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toResponse(r: { Header?: JsonObject; Body?: JsonValue } | undefined) {
  const { ClientTag: _tag, ...header } = r?.Header ?? {};
  return { header, body: r?.Body ?? null };
}

async function main(): Promise<void> {
  const [host, out] = process.argv.slice(2);
  if (!host || !out) throw new Error("usage: leap-gap-probe <host> <out.json>");
  const raw = new LeapConnection({ host });
  await raw.connect();
  const conn = new GuardedConnection(raw, null);
  const frames: Frame[] = [];
  const pushes: JsonValue[] = [];
  raw.onEvent = (msg) => {
    pushes.push({
      CommuniqueType: msg.CommuniqueType ?? null,
      Header: msg.Header ?? null,
      Body: msg.Body ?? null,
    });
  };

  const send = async (
    check: number,
    type: "ReadRequest" | "SubscribeRequest",
    url: string,
  ): Promise<Response> => {
    let response: Response;
    try {
      const r =
        type === "ReadRequest"
          ? await conn.read(url)
          : await conn.subscribe(url);
      response = toResponse(r);
    } catch (err) {
      response = { error: err instanceof Error ? err.message : String(err) };
    }
    frames.push({ check, type, url, response });
    console.log(
      `[${check}] ${type} ${url}: ${"error" in response ? response.error : String(response.header.StatusCode)}`,
    );
    await sleep(PACE_MS);
    return response;
  };

  try {
    await send(1, "ReadRequest", "/device?where=IsThisDevice:true");
    await send(1, "ReadRequest", "/device?where=IsThisDevice:false");

    const servers = await send(2, "ReadRequest", "/server");
    const body =
      "body" in servers && isJsonObject(servers.body) ? servers.body : {};
    const list = Object.values(body)[0];
    const serverHrefs = (Array.isArray(list) ? list : []).flatMap((s) =>
      isJsonObject(s) && isString(s.href) ? [s.href] : [],
    );
    for (const href of serverHrefs) await send(2, "ReadRequest", `${href}/id`);
    await send(2, "ReadRequest", `/server/${UNUSED_ID}/id`);

    await send(3, "ReadRequest", "/system/away/1");
    await send(3, "ReadRequest", "/system/away/1/status");

    const { area, deny, zones } = OFFICE_SCOPE;
    const scope = await resolveScope(raw, area, deny, zones);
    const buttons = [...scope.hrefs]
      .filter((h) => h.startsWith("/button/"))
      .sort();
    for (const b of buttons)
      await send(4, "SubscribeRequest", `${b}/status/event`);
    const before = pushes.length;
    await sleep(LISTEN_MS);
    console.log(`[4] quiet listen: ${pushes.length - before} pushes`);

    await send(5, "SubscribeRequest", "/system/away/1/status");

    await send(6, "ReadRequest", `${zones[0]}/commandprocessor`);
    if (buttons[0])
      await send(6, "ReadRequest", `${buttons[0]}/commandprocessor`);
    await send(6, "ReadRequest", `/button/${UNUSED_ID}/commandprocessor`);
  } finally {
    raw.close();
    writeFileSync(
      out,
      `${JSON.stringify({ host: "<host>", frames, pushes }, null, 2)}\n`,
    );
    console.log(`${frames.length} frames, ${pushes.length} pushes -> ${out}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
