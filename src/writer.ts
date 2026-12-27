import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import type { AdapterOptions, FileChange } from "./types.js";

export function readIfExists(file: string): string | null {
  if (!existsSync(file)) return null;
  return readFileSync(file, "utf8");
}

export function backupPath(file: string): string {
  return `${file}.add-hook.bak`;
}

function ensureBackup(file: string): void {
  const backup = backupPath(file);
  if (existsSync(file) && !existsSync(backup)) {
    copyFileSync(file, backup);
  }
}

function atomicWrite(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.add-hook.tmp-${process.pid}`;
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, file);
}

/**
 * Apply file changes to ctx.home. Backups are written before the first write
 * to an existing file. In dry-run mode nothing is touched.
 */
export function applyChanges(changes: FileChange[], opts: AdapterOptions = {}): void {
  if (opts.dryRun) return;
  for (const change of changes) {
    if (change.before === change.after) continue;
    if (change.after === null) {
      if (existsSync(change.path)) {
        ensureBackup(change.path);
        rmSync(change.path, { force: true });
      }
      cleanupRestored(change);
      continue;
    }
    if (existsSync(change.path)) ensureBackup(change.path);
    atomicWrite(change.path, change.after);
    cleanupRestored(change);
  }
}

/** Remove the backup once a file is gone or back to its pre-add-hook content. */
export function cleanupRestored(change: FileChange): void {
  const backup = backupPath(change.path);
  if (!existsSync(backup)) return;
  if (change.after === null) {
    rmSync(backup, { force: true });
    return;
  }
  const original = readFileSync(backup, "utf8");
  if (original === change.after) rmSync(backup, { force: true });
}

export function renderDiff(change: FileChange, cwd?: string): string {
  if (change.before === change.after) return "";
  const label = cwd && change.path.startsWith(cwd)
    ? change.path.slice(cwd.length).replace(/^\/+/, "")
    : change.path;
  if (change.before === null) {
    return `--- /dev/null\n+++ b/${label}\n${splitLines(change.after ?? "").map((l) => `+${l}`).join("\n")}\n`;
  }
  if (change.after === null) {
    return `--- a/${label}\n+++ /dev/null\n${splitLines(change.before).map((l) => `-${l}`).join("\n")}\n`;
  }
  const before = splitLines(change.before);
  const after = splitLines(change.after);
  const removed = before.filter((line) => !after.includes(line));
  const added = after.filter((line) => !before.includes(line));
  return [
    `--- a/${label}`,
    `+++ b/${label}`,
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
    "",
  ].join("\n");
}

function splitLines(text: string): string[] {
  return text.replace(/\n$/, "").split("\n");
}

export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
