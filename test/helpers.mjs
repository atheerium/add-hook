import { cpSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function tempHome(template) {
  const dir = mkdtempSync(join(tmpdir(), "add-hook-test-"));
  if (template) {
    cpSync(join(root, "test", "fixtures", "homes", template), dir, { recursive: true });
  }
  return dir;
}

export function treeOf(dir) {
  const entries = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      const rel = relative(dir, full);
      if (entry.isDirectory()) {
        entries.push(`${rel}/`);
        walk(full);
      } else {
        entries.push(`${rel}`);
      }
    }
  };
  walk(dir);
  return entries.sort();
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function runCli(args, options = {}) {
  return spawnSync(process.execPath, [join(root, "dist", "cli.js"), ...args], {
    encoding: "utf8",
    ...options,
  });
}
