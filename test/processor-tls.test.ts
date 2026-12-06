import assert from "node:assert/strict";
import { test } from "node:test";
import type { PeerCertificate } from "node:tls";
import { serverIdentityCheck } from "../lib/processor-tls";

const NAME = "radiora3-0123456789ab-server";
const dn = (cn: string) => ({
  C: "US",
  ST: "PA",
  L: "CB",
  O: "Lutron",
  OU: "Lutron",
  CN: cn,
});
const certFor = (name: string): PeerCertificate => ({
  ca: false,
  raw: Buffer.alloc(0),
  subject: dn(name),
  issuer: dn("radioRa3-processors"),
  subjectaltname: `DNS:${name}`,
  valid_from: "",
  valid_to: "",
  serialNumber: "",
  fingerprint: "",
  fingerprint256: "",
  fingerprint512: "",
});

test("accepts the pinned processor name", () => {
  assert.equal(
    serverIdentityCheck("10.x.x.x", NAME)("10.x.x.x", certFor(NAME)),
    undefined,
  );
});

test("rejects a different processor's certificate", () => {
  const err = serverIdentityCheck("10.x.x.x", NAME)(
    "10.x.x.x",
    certFor("radiora3-ffffffffffff-server"),
  );
  assert.ok(err instanceof Error);
});

test("with no pinned name, rejects and reports the presented name", () => {
  const err = serverIdentityCheck("10.x.x.x", undefined)(
    "10.x.x.x",
    certFor(NAME),
  );
  assert.ok(err instanceof Error);
  assert.match(err.message, new RegExp(NAME));
  assert.match(err.message, /serverName/);
});
