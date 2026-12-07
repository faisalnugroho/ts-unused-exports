import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import { globToRegExp, isIgnored } from "./glob";

export type ExportKind =
  | "function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "const"
  | "let"
  | "var"
  | "namespace"
  | "default"
  | "unknown";

export interface UnusedExport {
  /** Path relative to the project root (forward slashes). */
  file: string;
  /** 1-based line number. */
  line: number;
  /** 1-based column number. */
  character: number;
  /** Exported name as it appears to importers ("default" for default exports). */
  name: string;
  kind: ExportKind;
}

export interface AnalyzeOptions {
  /** Absolute path to a tsconfig.json file. */
  project: string;
  /** Extra ignore globs, added on top of the defaults (test/spec files, *.d.ts). */
  ignore?: string[];
  /**
   * Entry-point globs (relative to the project root). When given, these
   * REPLACE the default entry-point detection. All exports of an entry-point
   * file count as used.
   */
  entry?: string[];
}

interface OwnedExport {
  file: string; // absolute path
  name: string;
  kind: ExportKind;
  line: number;
  character: number;
}

const ENTRY_BASENAME = /^index\.(ts|tsx|mts|cts)$/;

/**
 * Find exports that are never imported, re-exported, or exposed from an
 * entry point, for the TypeScript project described by `options.project`.
 *
 * Rules (also documented in README.md):
 * - Usage only counts when the referencing file is a DIFFERENT file from the
 *   file that owns the export. An export used only inside its own file is
 *   still reported.
 * - `export * from './x'` and `export { a } from './x'` count as usage of
 *   the re-exported symbols. Namespace imports (`import * as ns`) and
 *   dynamic `import()` / `require()` count as usage of every export of the
 *   target module. Side-effect-only imports (`import './x'`) do not.
 * - Type-only imports and exports count exactly like value imports/exports.
 * - Files matching the ignore globs are excluded entirely: their exports are
 *   not reported, and imports from them do not count as usage.
 * - Entry points: files named `index.*` plus the targets of `main`,
 *   `types`, and `exports` in the project root's package.json (when it
 *   exists). `--entry` replaces this detection.
 */
export function analyze(options: AnalyzeOptions): UnusedExport[] {
  const tsconfigPath = path.resolve(options.project);
  const projectRoot = path.dirname(tsconfigPath);

  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (configFile.error) {
    throw new Error(
      `Cannot read tsconfig at ${tsconfigPath}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, " ")}`,
    );
  }
  const parsed = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    projectRoot,
    undefined,
    tsconfigPath,
  );
  if (parsed.errors.length > 0) {
    const first = parsed.errors[0];
    throw new Error(
      `Invalid tsconfig at ${tsconfigPath}: ${ts.flattenDiagnosticMessageText(first.messageText, " ")}`,
    );
  }

  const program = ts.createProgram({
    options: parsed.options,
    rootNames: parsed.fileNames,
  });
  const checker = program.getTypeChecker();

  // ---- Collect the files we analyze -------------------------------------
  const analyzed = new Map<string, ts.SourceFile>(); // absolute path -> source file
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const fileName = path.normalize(sf.fileName);
    if (fileName.includes(`${path.sep}node_modules${path.sep}`)) continue;
    const rel = toRelative(projectRoot, fileName);
    if (isIgnored(rel, options.ignore ?? [])) continue;
    analyzed.set(fileName, sf);
  }

  // ---- Entry points ------------------------------------------------------
  const entryFiles = new Set<string>();
  if (options.entry && options.entry.length > 0) {
    for (const [fileName] of analyzed) {
      const rel = toRelative(projectRoot, fileName);
      if (matchesEntryGlobs(options.entry, rel)) entryFiles.add(fileName);
    }
  } else {
    for (const [fileName] of analyzed) {
      if (ENTRY_BASENAME.test(path.basename(fileName))) entryFiles.add(fileName);
    }
    for (const target of readPackageEntryTargets(projectRoot)) {
      const resolved = path.normalize(path.resolve(projectRoot, target));
      if (analyzed.has(resolved)) entryFiles.add(resolved);
    }
  }

  // ---- Pass 1: ownership — every export, resolved to its declaration -----
  const owned = new Map<string, OwnedExport>(); // `${file}\0${name}` -> export
  for (const [fileName, sf] of analyzed) {
    const moduleSymbol = checker.getSymbolAtLocation(sf);
    if (!moduleSymbol) continue;
    for (const exportSymbol of checker.getExportsOfModule(moduleSymbol)) {
      const ownedExport = resolveOwnedExport(checker, sf, exportSymbol);
      if (!ownedExport) continue;
      // Only track exports whose declaration lives in an analyzed file.
      if (!analyzed.has(ownedExport.file)) continue;
      owned.set(key(ownedExport.file, ownedExport.name), ownedExport);
    }
  }

  // ---- Pass 2: usage ------------------------------------------------------
  const used = new Set<string>();
  const markUsed = (targetFile: string, exportName: string, fromFile: string) => {
    if (targetFile === fromFile) return; // same-file references do not count
    used.add(key(targetFile, exportName));
  };
  const markAllUsed = (targetFile: string, fromFile: string) => {
    if (targetFile === fromFile) return;
    for (const [k, exp] of owned) {
      if (exp.file === targetFile) used.add(k);
    }
  };

  for (const [fileName, sf] of analyzed) {
    visit(sf);
    function visit(node: ts.Node): void {
      // import ... from './x'  (value and `import type` alike)
      if (ts.isImportDeclaration(node)) {
        const target = resolveModule(node.moduleSpecifier, fileName, parsed.options, program);
        if (target && analyzed.has(target)) {
          const clause = node.importClause;
          if (clause) {
            if (clause.name) markUsed(target, "default", fileName);
            const bindings = clause.namedBindings;
            if (bindings) {
              if (ts.isNamespaceImport(bindings)) {
                markAllUsed(target, fileName);
              } else {
                for (const el of bindings.elements) {
                  // `import { a as b }` uses the export named `a`.
                  markUsed(target, (el.propertyName ?? el.name).text, fileName);
                }
              }
            }
          }
          // Side-effect-only import (`import './x'`) marks nothing.
        }
      }
      // import foo = require('./x')
      else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      ) {
        const target = resolveModule(node.moduleReference.expression, fileName, parsed.options, program);
        if (target && analyzed.has(target)) markAllUsed(target, fileName);
      }
      // export ... from './x'  (re-exports count as usage)
      else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        const target = resolveModule(node.moduleSpecifier, fileName, parsed.options, program);
        if (target && analyzed.has(target)) {
          if (!node.exportClause) {
            markAllUsed(target, fileName); // export * from './x'
          } else if (ts.isNamedExports(node.exportClause)) {
            for (const el of node.exportClause.elements) {
              markUsed(target, (el.propertyName ?? el.name).text, fileName);
            }
          }
          // `export * as ns from './x'` also exposes every export of the
          // target under a namespace, so it counts as usage of all of them.
          if (node.isTypeOnly === false && node.exportClause && ts.isNamespaceExport(node.exportClause)) {
            markAllUsed(target, fileName);
          }
        }
      }
      // Dynamic import('./x') and require('./x')
      else if (ts.isCallExpression(node)) {
        const arg = node.arguments[0];
        const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        const isRequire =
          ts.isIdentifier(node.expression) && node.expression.text === "require";
        if ((isDynamicImport || isRequire) && arg && ts.isStringLiteral(arg)) {
          const target = resolveModule(arg, fileName, parsed.options, program);
          if (target && analyzed.has(target)) markAllUsed(target, fileName);
        }
      }
      ts.forEachChild(node, visit);
    }
  }

  // ---- Entry points count as used ----------------------------------------
  for (const fileName of entryFiles) {
    for (const [k, exp] of owned) {
      if (exp.file === fileName) used.add(k);
    }
  }

  // ---- Report --------------------------------------------------------------
  const result: UnusedExport[] = [];
  for (const [k, exp] of owned) {
    if (used.has(k)) continue;
    result.push({
      character: exp.character,
      file: toRelative(projectRoot, exp.file),
      kind: exp.kind,
      line: exp.line,
      name: exp.name,
    });
  }
  result.sort(
    (a, b) =>
      a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name),
  );
  return result;
}

/** Resolve an export symbol to the file/name/kind that actually declares it. */
function resolveOwnedExport(
  checker: ts.TypeChecker,
  ownerFile: ts.SourceFile,
  exportSymbol: ts.Symbol,
): OwnedExport | undefined {
  let symbol = exportSymbol;
  if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
    try {
      symbol = checker.getAliasedSymbol(symbol);
    } catch {
      return undefined;
    }
  }
  const declarations = symbol.getDeclarations();
  if (!declarations || declarations.length === 0) return undefined;
  const decl = declarations[0];
  const declFile = decl.getSourceFile();
  const fileName = path.normalize(declFile.fileName);

  const name = exportSymbol.name;
  let kind: ExportKind = "unknown";
  let pos = decl.getStart();

  if (ts.isFunctionDeclaration(decl)) {
    kind = "function";
    if (decl.name) pos = decl.name.getStart();
  } else if (ts.isClassDeclaration(decl)) {
    kind = "class";
    if (decl.name) pos = decl.name.getStart();
  } else if (ts.isInterfaceDeclaration(decl)) {
    kind = "interface";
    pos = decl.name.getStart();
  } else if (ts.isTypeAliasDeclaration(decl)) {
    kind = "type";
    pos = decl.name.getStart();
  } else if (ts.isEnumDeclaration(decl)) {
    kind = "enum";
    pos = decl.name.getStart();
  } else if (ts.isVariableDeclaration(decl)) {
    kind = variableKind(decl);
    if (ts.isIdentifier(decl.name)) pos = decl.name.getStart();
  } else if (ts.isModuleDeclaration(decl)) {
    kind = "namespace";
    if (decl.name) pos = decl.name.getStart();
  } else if (ts.isExportAssignment(decl) || ts.isExportSpecifier(decl)) {
    // `export default <expression>` — no named declaration to point at.
    kind = name === "default" ? "default" : "unknown";
    pos = decl.getStart();
  }

  const { line, character } = declFile.getLineAndCharacterOfPosition(pos);
  return { character: character + 1, file: fileName, kind, line: line + 1, name };
}

function variableKind(decl: ts.VariableDeclaration): ExportKind {
  const list = decl.parent;
  if (ts.isVariableDeclarationList(list)) {
    if ((list.flags & ts.NodeFlags.Const) !== 0) return "const";
    if ((list.flags & ts.NodeFlags.Let) !== 0) return "let";
  }
  return "var";
}

/** Resolve a module specifier to an absolute file path in the program, if any. */
function resolveModule(
  specifier: ts.Node,
  containingFile: string,
  options: ts.CompilerOptions,
  program: ts.Program,
): string | undefined {
  const text = ts.isStringLiteral(specifier) ? specifier.text : undefined;
  if (!text) return undefined;
  const resolved = ts.resolveModuleName(text, containingFile, options, ts.sys);
  const fileName = resolved.resolvedModule?.resolvedFileName;
  if (!fileName) return undefined;
  const normalized = path.normalize(fileName);
  // Only report modules the program actually contains.
  return program.getSourceFile(normalized) ? normalized : undefined;
}

/** Targets of `main`, `types`, and `exports` in the project root's package.json. */
function readPackageEntryTargets(projectRoot: string): string[] {
  const pkgPath = path.join(projectRoot, "package.json");
  if (!fs.existsSync(pkgPath)) return [];
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
    const out: string[] = [];
    const collect = (value: unknown): void => {
      if (typeof value === "string") {
        if (/\.(mjs|cjs|js|mts|cts|ts|tsx|jsx)$/.test(value)) out.push(value);
      } else if (value && typeof value === "object") {
        for (const v of Object.values(value)) collect(v);
      }
    };
    collect(pkg["main"]);
    collect(pkg["types"]);
    collect(pkg["typings"]);
    collect(pkg["exports"]);
    return out;
  } catch {
    return [];
  }
}

function matchesEntryGlobs(patterns: readonly string[], relativePath: string): boolean {
  const normalized = relativePath.split("\\").join("/");
  return patterns.some((p) => globToRegExp(p).test(normalized));
}

function toRelative(projectRoot: string, fileName: string): string {
  return path.relative(projectRoot, fileName).split(path.sep).join("/");
}

function key(file: string, name: string): string {
  return `${file}\0${name}`;
}
