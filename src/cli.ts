#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { analyze } from "./analyze";
import { formatJson, formatText } from "./format";

const VERSION: string = (() => {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"),
    ) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

const HELP = `ts-unused-exports — find unused exports in TypeScript projects.

Usage:
  ts-unused-exports [project-dir] [options]

Arguments:
  project-dir            Directory containing tsconfig.json (default: current directory)

Options:
  --project <path>       Path to tsconfig.json (default: <project-dir>/tsconfig.json)
  --ignore <glob...>     Extra globs to exclude, in addition to the defaults
                         (default ignores: **/*.test.ts, **/*.spec.ts, **/*.d.ts)
  --entry <glob...>      Entry-point globs; replaces the default detection
                         (default: files named index.* plus package.json
                         main/types/exports targets)
  --format <text|json>   Output format (default: text)
  --error                Exit with code 1 when unused exports are found (for CI)
  --help, -h             Show this help
  --version, -v          Show the version

Examples:
  ts-unused-exports
  ts-unused-exports ./packages/api --format json
  ts-unused-exports --project ./tsconfig.json --error
`;

interface CliOptions {
  projectDir: string;
  tsconfigPath?: string;
  ignore: string[];
  entry?: string[];
  format: "text" | "json";
  error: boolean;
}

function parseArgs(argv: string[]): CliOptions | { help: true } | { version: true } {
  const opts: CliOptions = {
    error: false,
    format: "text",
    ignore: [],
    projectDir: process.cwd(),
  };
  let positional: string | undefined;
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--version" || arg === "-v") return { version: true };
    if (arg === "--project") {
      const value = argv[++i];
      if (!value) fail("--project requires a path");
      opts.tsconfigPath = value;
    } else if (arg === "--ignore" || arg === "--entry") {
      const values: string[] = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) values.push(argv[++i]);
      if (values.length === 0) fail(`${arg} requires at least one glob`);
      if (arg === "--ignore") opts.ignore.push(...values);
      else opts.entry = values;
    } else if (arg === "--format") {
      const value = argv[++i];
      if (value !== "text" && value !== "json") {
        fail(`--format must be "text" or "json", got ${JSON.stringify(value)}`);
      }
      opts.format = value;
    } else if (arg === "--error") {
      opts.error = true;
    } else if (arg.startsWith("--")) {
      fail(`Unknown option: ${arg}\nRun with --help to see the available options.`);
    } else if (positional === undefined) {
      positional = arg;
    } else {
      fail(`Unexpected argument: ${arg}`);
    }
    i += 1;
  }
  if (positional !== undefined) opts.projectDir = path.resolve(positional);
  return opts;
}

function fail(message: string): never {
  process.stderr.write(`ts-unused-exports: ${message}\n`);
  process.exit(2);
}

function main(): void {
  const parsed = parseArgs(process.argv.slice(2));
  if ("help" in parsed) {
    process.stdout.write(HELP);
    return;
  }
  if ("version" in parsed) {
    process.stdout.write(`ts-unused-exports ${VERSION}\n`);
    return;
  }

  const tsconfigPath = parsed.tsconfigPath
    ? path.resolve(parsed.tsconfigPath)
    : path.join(parsed.projectDir, "tsconfig.json");
  if (!fs.existsSync(tsconfigPath)) {
    fail(`tsconfig not found: ${tsconfigPath}`);
  }

  let unused;
  try {
    unused = analyze({
      entry: parsed.entry,
      ignore: parsed.ignore,
      project: tsconfigPath,
    });
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
    return; // unreachable — fail() exits, but keeps the type checker happy
  }

  process.stdout.write(
    (parsed.format === "json" ? formatJson(unused) : formatText(unused)) + "\n",
  );
  if (parsed.error && unused.length > 0) process.exit(1);
}

main();
