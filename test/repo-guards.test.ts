/**
 * Repo rules that used to live as prose in agent instructions. Each one is a
 * check here instead, so it holds whether or not anyone read the prose.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  agentFacingFiles,
  checkText,
  ROOT,
  trackedMarkdown,
} from "../tools/check-agent-text";

const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
/**
 * `git grep -E` hits. Patterns must not use `\b`: glibc's ERE supports it but
 * macOS's does not (it matches nothing there), so spell boundaries out.
 */
const gitGrep = (pattern: string, ...paths: string[]): string[] => {
  try {
    const out = execFileSync("git", ["grep", "-nE", pattern, "--", ...paths], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return out.split("\n").filter(Boolean);
  } catch (err) {
    if (err instanceof Error && "status" in err && err.status === 1) return []; // no match
    throw err;
  }
};
/** Not part of an identifier on this side. */
const W = "[^A-Za-z0-9_]";

describe("agent-facing text", () => {
  it("names only paths, scripts and make targets that exist", () => {
    const files = [...new Set([...agentFacingFiles(), ...trackedMarkdown()])];
    const findings = files.flatMap((f) => checkText(f, read(f)));
    assert.deepEqual(
      findings.map((f) => `${f.file}:${f.line}: ${f.message}`),
      [],
    );
  });

  it("usage lines in source name tools that exist (tools move between folders)", () => {
    const missing = gitGrep(
      String.raw`npx tsx (tools|cli|bridge)/[A-Za-z0-9_./-]+\.ts`,
      "*.ts",
    )
      .flatMap((hit) =>
        [...hit.matchAll(/npx tsx ((?:tools|cli|bridge)\/[\w./-]+\.ts)/g)].map(
          (m) => `${hit.split(":").slice(0, 2).join(":")}: ${m[1]}`,
        ),
      )
      .filter((h) => !existsSync(join(ROOT, h.split(": ")[1])));
    assert.deepEqual(missing, []);
  });

  it("puts no LAN addresses in tracked docs (config.json holds them)", () => {
    // Factory defaults baked into device firmware are protocol facts, not
    // addresses on this network.
    const deviceDefaults = ["192.168.250.1", "192.168.3.1"];
    const hits = gitGrep(
      String.raw`(^|[^0-9.])(10\.[0-9]+|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]+\.[0-9]+([^0-9.]|$)`,
      "*.md",
    ).filter((hit) => !deviceDefaults.some((ip) => hit.includes(ip)));
    assert.deepEqual(hits, []);
  });
});

describe("runtime", () => {
  it("uses Node + tsx, not Bun", () => {
    assert.deepEqual(
      gitGrep(
        String.raw`(^|${W})Bun\.[a-z]|import\.meta\.dir(${W}|$)`,
        "*.ts",
        "*.tsx",
      ),
      [],
    );
    const pkg = JSON.parse(read("package.json"));
    for (const [name, cmd] of Object.entries<string>(pkg.scripts)) {
      assert.doesNotMatch(cmd, /\bbunx?\b/, `script ${name}`);
    }
  });
});

describe("firmware", () => {
  it("flashes with OpenOCD; nothing in the repo calls st-flash", () => {
    assert.match(read("firmware/Makefile"), /^flash:[\s\S]*?openocd/m);
    assert.deepEqual(
      gitGrep(
        String.raw`(^|[^A-Za-z0-9_-])st-flash([^A-Za-z0-9_-]|$)`,
        "*.sh",
        "*.ts",
        "*.py",
        "Makefile",
        "*.cmake",
        ":(exclude)test/repo-guards.test.ts",
      ),
      [],
    );
  });

  it("exposes no `ot reset` in the shell (it can drop the NCP into DFU)", () => {
    const src = read("firmware/src/shell/shell.cpp");
    const start = src.indexOf("static void cmd_ot(const char* arg)");
    assert.ok(start >= 0, "cmd_ot not found");
    const end = src.indexOf("\nstatic ", start + 1);
    assert.doesNotMatch(src.slice(start, end), /"reset"/);
  });
});

describe("ccx", () => {
  it("encodes CBOR with the integer-key encoder, not cbor-x", () => {
    // cbor-x turns object keys into strings; CCX bodies need integer keys.
    assert.doesNotMatch(read("ccx/encoder.ts"), /from ["']cbor-x["']/);
  });
});

describe("bridge", () => {
  it("is a passive Thread sniffer: no LEAP client", () => {
    assert.deepEqual(
      gitGrep("leap-client|LeapConnection", ":(glob)bridge/**/*.ts"),
      [],
    );
  });
});
