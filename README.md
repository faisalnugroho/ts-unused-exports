# ts-unused-exports

[![CI](https://github.com/faisalnugroho/ts-unused-exports/actions/workflows/ci.yml/badge.svg)](https://github.com/faisalnugroho/ts-unused-exports/actions/workflows/ci.yml)

Find unused exports in TypeScript projects — fast, zero-config, one job done well.

## Why this exists

The old standard tool for this job, **ts-prune**, is gone — its repository
([nwtgck/ts-prune](https://github.com/nwtgck/ts-prune)) now returns 404.
The living alternative, [knip](https://github.com/webpro-nl/knip) (12.8k
stars), is an excellent all-in-one linter, but it is exactly that: all-in-one.
It finds unused files, dependencies, exports, types, and more, and it expects
a config file.

`ts-unused-exports` does **one thing**: it finds unused exports. No config
file, no plugins, no setup. Point it at a project and it lists what nothing
imports.

## Install

```sh
npm i -D ts-unused-exports
```

Or run it without installing:

```sh
npx ts-unused-exports
```

Requires Node 20+.

## Example

A small project, `src/math.ts`:

```ts
export function add(a: number, b: number): number {
  return a + b;
}

export function multiply(a: number, b: number): number {
  return a * b;
}

export function divide(a: number, b: number): number {
  return a / b;
}

export const PI = 3.14159;
export const EULER = 2.71828;
```

`src/app.ts` only uses `add` and `PI`:

```ts
import { add, PI } from "./math";

console.log(add(2, 3), PI);
```

Run the tool:

```console
$ npx ts-unused-exports
src/math.ts:5:17 - multiply (function)
src/math.ts:9:17 - divide (function)
src/math.ts:14:14 - EULER (const)

3 unused exports in 1 file.
```

Delete the dead exports and run it again:

```console
$ npx ts-unused-exports
No unused exports found.
```

JSON output for scripts and other tools:

```console
$ npx ts-unused-exports --format json
[
  {
    "character": 17,
    "file": "src/math.ts",
    "kind": "function",
    "line": 5,
    "name": "multiply"
  }
]
```

## What counts as "used"

An export is used when it is:

- imported by another file — value imports and `import type` alike,
- re-exported by another file (`export * from './x'` or `export { a } from './x'`),
- reached through a namespace import (`import * as ns from './x'`) or a
  dynamic `import('./x')` / `require('./x')`,
- exported from an entry point (see below).

Exports of every kind are checked: functions, classes, `const`/`let`/`var`,
interfaces, types, enums, namespaces, and default exports.

### Entry points

All exports of an entry-point file count as used, because entry points are
the public surface of a package. By default, entry points are:

- any file named `index.ts` / `index.tsx` / `index.mts` / `index.cts`
  (barrel files), and
- the targets of `main`, `types`, and `exports` in the project root's
  `package.json`, when that file exists.

Override with `--entry <glob...>` — when given, it replaces the default
detection entirely. For example, to treat every file under `src/public/` as
an entry point:

```sh
npx ts-unused-exports --entry 'src/public/**/*.ts'
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `[project-dir]` | `.` | Directory containing `tsconfig.json` |
| `--project <path>` | `<project-dir>/tsconfig.json` | Path to a `tsconfig.json` |
| `--ignore <glob...>` | see below | Extra globs to exclude, added to the defaults |
| `--entry <glob...>` | `index.*` + `package.json` targets | Entry-point globs (replaces the default) |
| `--format <text\|json>` | `text` | Output format |
| `--error` | off | Exit with code 1 when unused exports are found (for CI) |
| `--help`, `-h` | | Show help |
| `--version`, `-v` | | Show the version |

Default ignores (always applied, `--ignore` adds to them):

```
**/*.test.ts   **/*.test.tsx   **/*.test.mts   **/*.test.cts
**/*.spec.ts   **/*.spec.tsx   **/*.spec.mts   **/*.spec.cts
**/*.d.ts      **/node_modules/**
```

Ignored files are excluded entirely: their exports are never reported, and
imports from them do not count as usage.

## Use in CI

```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npx ts-unused-exports --error
```

`--error` makes the step fail while any unused export remains, so dead code
cannot creep back in.

## Comparison

| | ts-unused-exports | knip | ts-prune |
| --- | --- | --- | --- |
| Finds | Unused exports only | Unused files, dependencies, exports, types, and more | Unused exports only |
| Config file | None — zero-config | `knip.json` / config file | None (CLI flags) |
| Runtime dependencies | `typescript` only | Multiple | — |
| Status | Maintained (this repo) | Actively maintained (12.8k stars) | Repository returns 404 |

Use knip when you want the full audit. Use this when you want the one answer,
fast, with nothing to configure.

## How it works

The tool builds a TypeScript program from your `tsconfig.json` with the
official `typescript` compiler API, resolves every export to its declaring
file (following re-export aliases through barrels), then marks exports used
when another file imports, re-exports, or dynamically imports them. Entry
points are excluded. Everything else is reported with file, line, column,
name, and kind.

Only the files your `tsconfig.json` includes are analyzed. Files under
`node_modules` are never analyzed.

## Limitations (honest list)

- **Dynamic imports are namespace-level.** `import('./x')` and
  `require('./x')` mark *every* export of the target as used — the tool does
  not track which properties you read off the imported namespace.
- **Side-effect-only imports don't count.** `import './x'` keeps nothing
  alive; it imports no names.
- **Same-file use doesn't count.** An export referenced only inside its own
  file is still reported. Usage has to come from another file.
- **Ignored files don't count as usage.** If an export is only imported by a
  test file (ignored by default), it is reported as unused. Use `--ignore`
  with care, or import it from non-test code.
- **Dynamic specifiers aren't resolved.** `import(someVariable)` is ignored.
- **CommonJS `export =` is not analyzed.**
- **No reachability analysis.** An export imported only by another unused
  export still counts as used. This tool answers "is it imported anywhere",
  not "is it reachable from an entry point".

If any of these bites you, [open an issue](https://github.com/faisalnugroho/ts-unused-exports/issues).

## Contributing

```sh
git clone https://github.com/faisalnugroho/ts-unused-exports.git
cd ts-unused-exports
npm install
npm test        # builds, then runs the test suite (node:test)
```

Tests live in `test/` and run against fixture projects in
`test/fixtures/`. A fix for a false positive (or a missed unused export)
should come with a fixture case that proves it.

## License

MIT — see [LICENSE](LICENSE).
