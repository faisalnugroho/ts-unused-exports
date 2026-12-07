import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(repoRoot, "dist", "cli.js");
const basicProject = path.join(repoRoot, "test", "fixtures", "basic", "tsconfig.json");
const cleanProject = path.join(repoRoot, "test", "fixtures", "clean", "tsconfig.json");

function runCli(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
}

/** The exact unused exports the basic fixture must report. */
const EXPECTED_UNUSED = new Set([
  "src/a.ts:unusedFn",
  "src/a.ts:unusedConst",
  "src/a.ts:UnusedIface",
  "src/a.ts:UnusedType",
  "src/a.ts:UnusedEnum",
  "src/a.ts:UnusedClass",
  "src/c.ts:alsoUnused",
  "src/f.ts:fUnused",
  "src/l.ts:default",
  "src/m.ts:UnusedReType",
]);

/** Exports that must NEVER be reported for the basic fixture. */
const MUST_NOT_REPORT = [
  "src/a.ts:usedFn",
  "src/a.ts:usedConst",
  "src/a.ts:UsedIface",
  "src/a.ts:UsedType",
  "src/a.ts:UsedEnum",
  "src/a.ts:UsedClass",
  "src/c.ts:reExported",
  "src/index.ts:entryFn",
  "src/dyn.ts:dynFn",
  "src/f.ts:reExportedNamed",
  "src/h.ts:starExported",
  "src/h.ts:starAlsoExported",
  "src/j.ts:default",
  "src/m.ts:ReExportedType",
];

test("basic fixture: reports exactly the unused exports as JSON", () => {
  const res = runCli(["--project", basicProject, "--format", "json"]);
  assert.equal(res.status, 0, `stderr: ${res.stderr}`);
  const found = JSON.parse(res.stdout);
  assert.ok(Array.isArray(found), "JSON output must be an array");
  const keys = new Set(found.map((u) => `${u.file}:${u.name}`));
  assert.deepEqual(keys, EXPECTED_UNUSED);
  // Spot-check kinds and positions.
  const byName = new Map(found.map((u) => [u.name, u]));
  assert.equal(byName.get("unusedFn").kind, "function");
  assert.equal(byName.get("UnusedIface").kind, "interface");
  assert.equal(byName.get("UnusedType").kind, "type");
  assert.equal(byName.get("UnusedEnum").kind, "enum");
  assert.equal(byName.get("UnusedClass").kind, "class");
  assert.equal(byName.get("unusedConst").kind, "const");
  assert.equal(byName.get("default").kind, "function");
  for (const u of found) {
    assert.ok(Number.isInteger(u.line) && u.line >= 1, "line is 1-based");
    assert.ok(Number.isInteger(u.character) && u.character >= 1, "character is 1-based");
    assert.ok(u.file.startsWith("src/"), "file is relative to the project root");
  }
});

test("basic fixture: text output lists the same exports, and nothing else", () => {
  const res = runCli(["--project", basicProject]);
  assert.equal(res.status, 0, `stderr: ${res.stderr}`);
  const names = new Set(
    res.stdout
      .split("\n")
      .map((line) => line.match(/^(\S+):\d+:\d+ - (\S+) \(\w+\)$/)?.slice(1).join(":"))
      .filter(Boolean),
  );
  assert.deepEqual(names, EXPECTED_UNUSED);
  assert.match(res.stdout, /10 unused exports in 5 files\./);
});

test("basic fixture: used, re-exported, entry-point, and dynamic-import exports are not reported", () => {
  const res = runCli(["--project", basicProject, "--format", "json"]);
  const keys = new Set(JSON.parse(res.stdout).map((u) => `${u.file}:${u.name}`));
  for (const k of MUST_NOT_REPORT) {
    assert.ok(!keys.has(k), `${k} must not be reported`);
  }
  // The test file's own export is never reported, and its import of
  // unusedFn does not rescue it.
  assert.ok(keys.has("src/a.ts:unusedFn"), "unusedFn is still reported");
  assert.ok(![...keys].some((k) => k.startsWith("src/g.test.ts")), "test file exports are ignored");
});

test("--error exits non-zero when unused exports exist", () => {
  const res = runCli(["--project", basicProject, "--error"]);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /unusedFn/);
});

test("clean fixture: no unused exports, exit 0 with and without --error", () => {
  const plain = runCli(["--project", cleanProject]);
  assert.equal(plain.status, 0, `stderr: ${plain.stderr}`);
  assert.match(plain.stdout, /No unused exports found\./);
  const strict = runCli(["--project", cleanProject, "--error"]);
  assert.equal(strict.status, 0);
});

test("--entry replaces the default entry-point detection", () => {
  const res = runCli(["--project", basicProject, "--format", "json", "--entry", "src/a.ts"]);
  const keys = new Set(JSON.parse(res.stdout).map((u) => `${u.file}:${u.name}`));
  for (const k of [...EXPECTED_UNUSED]) {
    if (k.startsWith("src/a.ts:")) assert.ok(!keys.has(k), `${k} is covered by --entry`);
    else assert.ok(keys.has(k), `${k} is still reported`);
  }
});

test("--ignore excludes a file from the report", () => {
  const res = runCli(["--project", basicProject, "--format", "json", "--ignore", "src/c.ts"]);
  const keys = new Set(JSON.parse(res.stdout).map((u) => `${u.file}:${u.name}`));
  assert.ok(!keys.has("src/c.ts:alsoUnused"), "ignored file is not reported");
  assert.ok(keys.has("src/a.ts:unusedFn"), "other files are still reported");
});

test("missing tsconfig exits non-zero with a clear error", () => {
  const res = runCli(["--project", path.join(repoRoot, "test", "fixtures", "nope", "tsconfig.json")]);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /tsconfig not found/);
});
