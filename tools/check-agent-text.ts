#!/usr/bin/env npx tsx
/**
 * Drift check for agent-facing and contributor-facing markdown.
 *
 * Prose that names a file, an npm script or a make target goes stale the
 * moment the code moves. This check fails when it does, so the text has to
 * be fixed or deleted instead of quietly misleading the next reader.
 *
 * Checked in each file:
 *   - backticked repo paths (`firmware/src/x.c`, `tools/**.ts`) exist
 *   - `npm run <script>` names a script in package.json
 *   - `make <target>` / `make -C firmware <target>`, in backticks or a fenced
 *     block, names a firmware Makefile target
 *   - banned commands: Bun (the repo runs on Node + tsx), raw venv/pip (uv only)
 *
 * Tracked files are checked in CI. CLAUDE.md, AGENTS.md and .claude/skills are
 * gitignored here, so they are checked wherever they exist (local runs and the
 * pre-push hook).
 *
 * Usage: npx tsx tools/check-agent-text.ts [file.md ...]
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));

export interface Finding {
  file: string;
  line: number;
  message: string;
}

/** Top-level directories a backticked path must start with to be checked. */
const REPO_DIRS = [
  "bridge",
  "ccx",
  "cli",
  "docs",
  "firmware",
  "lib",
  "protocol",
  "test",
  "tools",
  "verification",
];

/** Paths that are generated, gitignored or created at runtime. */
const RUNTIME_PATHS = [
  /^firmware\/build(\/|$)/,
  /^firmware\/src\/ccx\/thread_config\.h$/,
  /^data\//,
  /^captures\//,
  /^build\//,
];

const BANNED: { re: RegExp; why: string }[] = [
  {
    re: /\bbunx\b|\bbun (run|x|install|add|test|build)\b|\bbun [\w./-]+\.tsx?\b|\bBun\.\w/,
    why: "Bun: this repo runs on Node + tsx",
  },
  { re: /python3? -m venv\b/, why: "raw venv: use `uv venv`" },
  { re: /(?<!uv )\bpip3? install\b/, why: "raw pip: use `uv pip install`" },
];

function scripts(): Set<string> {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  return new Set(Object.keys(pkg.scripts ?? {}));
}

function makeTargets(): Set<string> {
  const mk = readFileSync(join(ROOT, "firmware", "Makefile"), "utf8");
  const targets = new Set<string>();
  for (const m of mk.matchAll(/^([A-Za-z0-9_.-]+)\s*:(?!=)/gm))
    targets.add(m[1]);
  return targets;
}

/** Existence check; a path with `*`, `<x>` or `{a,b}` is checked up to that segment. */
function pathExists(p: string): boolean {
  const clean = p.replace(/:\d+(-\d+)?$/, "").replace(/[/:]+$/, "");
  // For a pattern, check the literal directory prefix before the first wildcard.
  const prefix: string[] = [];
  for (const seg of clean.split("/")) {
    if (/[*<{]/.test(seg)) break;
    prefix.push(seg);
  }
  return existsSync(join(ROOT, ...prefix));
}

export function checkText(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const known = scripts();
  const targets = makeTargets();
  const lines = text.split("\n");
  let inFence = false;
  lines.forEach((line, i) => {
    const at = (message: string) =>
      findings.push({ file, line: i + 1, message });
    if (/^\s*```/.test(line)) inFence = !inFence;
    // Commands only: a fenced line, or the backticked spans of a prose line.
    const code = inFence
      ? line
      : [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]).join("\n");

    for (const { re, why } of BANNED) if (re.test(line)) at(why);

    for (const m of line.matchAll(/npm run ([A-Za-z0-9:_-]+)/g)) {
      if (!known.has(m[1])) at(`npm script "${m[1]}" is not in package.json`);
    }

    // `make X` run in firmware/: either `cd firmware && make X` or `make -C firmware X`
    // or a bare `make X` inside a firmware-scoped doc line. Prose "make sure"
    // is not a command, so only code is read.
    for (const m of code.matchAll(
      /(?<![\w-])make (?:-C firmware )?([a-z][a-z0-9_-]*)/g,
    )) {
      const firmwareContext =
        /firmware/.test(line) ||
        /(^|\/)firmware\//.test(file) ||
        /nucleo/i.test(file);
      if (
        firmwareContext &&
        !targets.has(m[1]) &&
        !["-C", "test"].includes(m[1])
      ) {
        at(`make target "${m[1]}" is not in firmware/Makefile`);
      }
    }

    const runs = [
      ...line.matchAll(/(?:npx tsx|tsx|node) ([\w./-]+\.ts)\b/g),
    ].map((m) => m[1]);
    const ticked = [...line.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]);
    for (const p of new Set([...ticked, ...runs])) {
      const top = p.split("/")[0];
      if (!p.includes("/") || !REPO_DIRS.includes(top)) continue;
      if (/^https?:/.test(p) || /[()=]/.test(p)) continue;
      if (RUNTIME_PATHS.some((re) => re.test(p))) continue;
      const bare = p.replace(/::\w+$/, "");
      const docRelative = join(relative(ROOT, join(ROOT, file, "..")), bare);
      if (!pathExists(bare) && !pathExists(docRelative))
        at(`path \`${p}\` does not exist`);
    }
  });
  return findings;
}

/** Markdown read by agents or contributors before they touch code. */
export function agentFacingFiles(): string[] {
  const files: string[] = [];
  for (const f of ["CLAUDE.md", "AGENTS.md", "README.md"]) {
    if (existsSync(join(ROOT, f))) files.push(f);
  }
  for (const dir of ["bridge", "firmware", "protocol", "verification/lean"]) {
    const f = join(dir, "README.md");
    if (existsSync(join(ROOT, f))) files.push(f);
  }
  const skills = join(ROOT, ".claude", "skills");
  if (existsSync(skills)) {
    for (const name of readdirSync(skills)) {
      const f = join(".claude", "skills", name, "SKILL.md");
      if (existsSync(join(ROOT, f))) files.push(f);
    }
  }
  return files;
}

/** Tracked markdown, for checks that only make sense on published docs. */
export function trackedMarkdown(): string[] {
  const out = execFileSync("git", ["ls-files", "*.md"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return out.split("\n").filter(Boolean);
}

function main() {
  const args = process.argv.slice(2);
  const files = args.length
    ? args.map((f) => relative(ROOT, f))
    : agentFacingFiles();
  const findings = files.flatMap((f) =>
    checkText(f, readFileSync(join(ROOT, f), "utf8")),
  );
  for (const f of findings) console.log(`${f.file}:${f.line}: ${f.message}`);
  console.log(`${findings.length} finding(s) in ${files.length} file(s)`);
  process.exit(findings.length ? 1 : 0);
}

// Compare real paths: Node resolves symlinks in import.meta.url but not in
// argv[1], so a repo reached through a symlink (/tmp on macOS) would skip main().
if (
  process.argv[1] &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
)
  main();
