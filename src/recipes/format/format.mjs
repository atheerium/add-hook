#!/usr/bin/env node
// add-hook format: after a file edit, run prettier or dprint on that file if
// the tool is available locally or on PATH. Skips quietly otherwise.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";

function readPayload() {
  try {
    const raw = readFileSync(0, "utf8").trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function findOnPath(name) {
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const exts = process.platform === "win32"
    ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";")
    : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, `${name}${ext}`);
      try {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
      } catch {
        // ignore unreadable PATH entries
      }
    }
  }
  return null;
}

function findLocal(cwd, name) {
  let dir = cwd;
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, "node_modules", ".bin", name);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function findFormatter(cwd) {
  const prettier = findLocal(cwd, "prettier") ?? findOnPath("prettier");
  if (prettier) return { kind: "prettier", bin: prettier };
  const dprint = findLocal(cwd, "dprint") ?? findOnPath("dprint");
  if (dprint) return { kind: "dprint", bin: dprint };
  return null;
}

const payload = readPayload();
const rawInput = payload.tool_input ?? payload.input ?? payload.toolInput ?? {};
const toolInput = typeof rawInput === "string" ? {} : rawInput;
const filePath =
  toolInput.file_path ?? toolInput.filePath ?? toolInput.path ?? toolInput.target_file ?? toolInput.absolute_path;
if (!filePath || typeof filePath !== "string") process.exit(0);

const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd();
const absolute = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
try {
  if (!existsSync(absolute) || !statSync(absolute).isFile()) process.exit(0);
} catch {
  process.exit(0);
}

const formatter = findFormatter(dirname(absolute));
if (!formatter) process.exit(0);

const args = formatter.kind === "prettier" ? ["--write", absolute] : ["fmt", absolute];
try {
  spawnSync(formatter.bin, args, { cwd: dirname(absolute), stdio: "ignore", timeout: 30000 });
} catch {
  // formatting is best effort
}
process.exit(0);
