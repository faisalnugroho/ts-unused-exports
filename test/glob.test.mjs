import assert from "node:assert/strict";
import test from "node:test";
import { globToRegExp, isIgnored, matchesAnyGlob } from "../dist/glob.js";

test("glob: * matches within one directory level only", () => {
  assert.ok(globToRegExp("src/*.ts").test("src/a.ts"));
  assert.ok(!globToRegExp("src/*.ts").test("src/nested/a.ts"));
  assert.ok(!globToRegExp("src/*.ts").test("other/a.ts"));
});

test("glob: ** crosses directories, including zero directories", () => {
  assert.ok(globToRegExp("**/*.test.ts").test("src/a.test.ts"));
  assert.ok(globToRegExp("**/*.test.ts").test("a.test.ts"));
  assert.ok(globToRegExp("**/node_modules/**").test("node_modules/pkg/index.js"));
  assert.ok(globToRegExp("**/node_modules/**").test("a/node_modules/pkg/index.js"));
  assert.ok(!globToRegExp("**/*.test.ts").test("src/a.ts"));
});

test("glob: ? matches one character", () => {
  assert.ok(globToRegExp("src/?.ts").test("src/a.ts"));
  assert.ok(!globToRegExp("src/?.ts").test("src/ab.ts"));
});

test("isIgnored: default ignores test/spec/d.ts files", () => {
  assert.ok(isIgnored("src/a.test.ts"));
  assert.ok(isIgnored("src/a.spec.tsx"));
  assert.ok(isIgnored("src/a.d.ts"));
  assert.ok(isIgnored("src/nested/b.test.ts"));
  assert.ok(!isIgnored("src/a.ts"));
  assert.ok(isIgnored("src/b.ts", ["src/b.ts"]), "extra globs are added");
  assert.ok(!isIgnored("src/b.ts", ["src/c.ts"]));
});

test("matchesAnyGlob: true when any pattern matches", () => {
  assert.ok(matchesAnyGlob(["src/a.ts", "src/b.ts"], "src/b.ts"));
  assert.ok(!matchesAnyGlob(["src/a.ts"], "src/b.ts"));
});
