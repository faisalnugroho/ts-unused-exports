/**
 * Minimal glob matching (no dependencies).
 *
 * Supported syntax:
 *   `*`  matches any sequence of characters except `/`
 *   `?`  matches any single character except `/`
 *   `**` matches any sequence of characters, including `/`
 *
 * A pattern matches when it matches the whole path.
 */

/** Convert a single glob pattern to a RegExp. */
export function globToRegExp(pattern: string): RegExp {
  let out = "^";
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        // "**" — cross directory boundaries. When followed by "/", it
        // matches zero or more directories, so "**/*.test.ts" also matches
        // a test file at the project root.
        if (pattern[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 3;
        } else {
          out += ".*";
          i += 2;
        }
      } else {
        out += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      out += "[^/]";
      i += 1;
    } else {
      out += escapeRegExpChar(ch);
      i += 1;
    }
  }
  out += "$";
  return new RegExp(out);
}

function escapeRegExpChar(ch: string): string {
  return ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/** True when `path` matches any of the given glob patterns. */
export function matchesAnyGlob(patterns: readonly string[], path: string): boolean {
  return patterns.some((p) => globToRegExp(p).test(path));
}

/**
 * True when a path (relative to the project root, forward slashes) should be
 * excluded from analysis. `extra` patterns are added on top of the defaults.
 *
 * Default ignores: test/spec files and declaration files.
 */
export const DEFAULT_IGNORE: readonly string[] = [
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*.test.mts",
  "**/*.test.cts",
  "**/*.spec.ts",
  "**/*.spec.tsx",
  "**/*.spec.mts",
  "**/*.spec.cts",
  "**/*.d.ts",
  "**/node_modules/**",
];

export function isIgnored(relativePath: string, extra: readonly string[] = []): boolean {
  const normalized = relativePath.split("\\").join("/");
  return matchesAnyGlob([...DEFAULT_IGNORE, ...extra], normalized);
}
