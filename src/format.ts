import type { UnusedExport } from "./analyze";

/** Human-readable output: one `file:line:col - name (kind)` line per export. */
export function formatText(unused: readonly UnusedExport[]): string {
  if (unused.length === 0) return "No unused exports found.";
  const lines = unused.map(
    (u) => `${u.file}:${u.line}:${u.character} - ${u.name} (${u.kind})`,
  );
  const fileCount = new Set(unused.map((u) => u.file)).size;
  lines.push("");
  lines.push(
    `${unused.length} unused export${unused.length === 1 ? "" : "s"} in ${fileCount} file${fileCount === 1 ? "" : "s"}.`,
  );
  return lines.join("\n");
}

/** Machine-readable output: a JSON array of unused exports. */
export function formatJson(unused: readonly UnusedExport[]): string {
  return JSON.stringify(unused, null, 2);
}
