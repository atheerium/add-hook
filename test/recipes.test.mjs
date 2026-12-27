import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { root } from "./helpers.mjs";

const recipeDir = join(root, "dist", "recipes");

function runScript(script, args, options = {}) {
  return spawnSync(process.execPath, [join(recipeDir, ...script.split("/")), ...args], {
    encoding: "utf8",
    ...options,
  });
}

test("log recipe appends one JSON line per payload", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "add-hook-log-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "nested", "calls.jsonl");
  const payload = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } };
  assert.equal(runScript("log/log.mjs", ["--file", file], { input: JSON.stringify(payload) }).status, 0);
  assert.equal(runScript("log/log.mjs", ["--file", file], { input: JSON.stringify({ ...payload, tool_name: "Read" }) }).status, 0);
  const lines = readFileSync(file, "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0]);
  assert.equal(first.tool, "Bash");
  assert.equal(first.event, "PreToolUse");
  assert.deepEqual(first.payload.tool_input, { command: "ls" });
  assert.ok(!Number.isNaN(Date.parse(first.time)));
});

test("notify recipe calls notify-send on linux and skips quietly when missing", (t) => {
  if (process.platform !== "linux") return;
  const dir = mkdtempSync(join(tmpdir(), "add-hook-notify-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const out = join(dir, "out.txt");
  const fake = join(bin, "notify-send");
  writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${out}'\n`);
  chmodSync(fake, 0o755);

  const result = runScript("notify/notify.mjs", [], {
    input: JSON.stringify({ event: "session.stop" }),
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
  });
  assert.equal(result.status, 0);
  assert.match(readFileSync(out, "utf8"), /Agent finished/);

  const inputNeeded = runScript("notify/notify.mjs", [], {
    input: JSON.stringify({ event: "notification" }),
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
  });
  assert.equal(inputNeeded.status, 0);
  assert.match(readFileSync(out, "utf8"), /Agent needs your input/);

  const missing = runScript("notify/notify.mjs", [], {
    input: JSON.stringify({ event: "session.stop" }),
    env: { ...process.env, PATH: join(dir, "empty-path") },
  });
  assert.equal(missing.status, 0);
});

test("format recipe runs prettier when present and skips when absent", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "add-hook-format-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const file = join(dir, "app.ts");
  writeFileSync(file, "const x=1\n");
  const log = join(dir, "formatter.log");
  const fake = join(bin, "prettier");
  writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
  chmodSync(fake, 0o755);

  const payload = JSON.stringify({
    hook_event_name: "PostToolUse",
    tool_name: "Edit",
    tool_input: { file_path: file },
  });
  const result = runScript("format/format.mjs", [], {
    input: payload,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
  });
  assert.equal(result.status, 0);
  const args = readFileSync(log, "utf8");
  assert.match(args, /--write/);
  assert.match(args, /app\.ts/);

  const missing = runScript("format/format.mjs", [], {
    input: payload,
    env: { ...process.env, PATH: join(dir, "empty-path") },
  });
  assert.equal(missing.status, 0);
});

test("format recipe ignores non-existent files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "add-hook-format-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = runScript("format/format.mjs", [], {
    input: JSON.stringify({ tool_input: { file_path: join(dir, "missing.ts") } }),
    env: { ...process.env, PATH: join(dir, "empty-path") },
  });
  assert.equal(result.status, 0);
  assert.equal(existsSync(join(dir, "missing.ts")), false);
});
