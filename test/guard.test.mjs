import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const guard = join(root, "dist", "recipes", "guard", "guard.mjs");
const payloadDir = join(root, "test", "fixtures", "payloads");

function runGuard(payload) {
  return spawnSync(process.execPath, [guard], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    encoding: "utf8",
  });
}

function payloadFile(name) {
  return JSON.parse(readFileSync(join(payloadDir, name), "utf8"));
}

function assertAllowed(payload) {
  const result = runGuard(payload);
  assert.equal(result.status, 0, `expected allow, got status ${result.status}: ${result.stderr}`);
  assert.equal(result.stderr, "");
}

function assertBlocked(payload, pattern) {
  const result = runGuard(payload);
  assert.equal(result.status, 2, `expected block, got status ${result.status}: ${result.stderr}`);
  assert.match(result.stderr, /add-hook guard: blocked/);
  if (pattern) assert.match(result.stderr, pattern);
}

test("guard allows ls", () => {
  assertAllowed({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } });
  assertAllowed(payloadFile("claude-pre-tool-use-bash-ls.json"));
});

test("guard blocks rm -rf /", () => {
  assertBlocked(payloadFile("claude-pre-tool-use-bash-rm.json"), /recursive delete of root/);
  assertBlocked({ tool_name: "Bash", tool_input: { command: "rm -r -f /" } });
  assertBlocked({ tool_name: "Bash", tool_input: { command: "sudo rm --recursive --force /" } });
  assertBlocked({ tool_name: "Bash", tool_input: { command: "rm -rf /*" } });
});

test("guard allows non-root rm -rf", () => {
  assertAllowed({ tool_name: "Bash", tool_input: { command: "rm -rf /tmp/build" } });
  assertAllowed({ tool_name: "Bash", tool_input: { command: "rm file.txt" } });
});

test("guard blocks git push --force", () => {
  assertBlocked(payloadFile("claude-pre-tool-use-bash-git-force.json"), /force push/);
  assertBlocked({ tool_name: "Bash", tool_input: { command: "git push -f origin main" } });
  assertBlocked({ tool_name: "Bash", tool_input: { command: "git push --force-with-lease" } });
});

test("guard allows normal git push", () => {
  assertAllowed({ tool_name: "Bash", tool_input: { command: "git push origin main" } });
});

test("guard blocks .env writes", () => {
  assertBlocked(payloadFile("claude-pre-tool-use-write-env.json"), /\.env/);
  assertBlocked({ tool_name: "Edit", tool_input: { file_path: "config/.env.local" } });
  assertBlocked({ tool_name: "Bash", tool_input: { command: "echo TOKEN=secret > .env" } });
  assertBlocked({ tool_name: "Bash", tool_input: { command: "tee -a .env < /tmp/x" } });
});

test("guard allows .env reads and normal file edits", () => {
  assertAllowed({ tool_name: "Read", tool_input: { file_path: "/repo/.env" } });
  assertAllowed({ tool_name: "Edit", tool_input: { file_path: "/repo/src/app.ts" } });
  assertAllowed({ tool_name: "Bash", tool_input: { command: "cat .env > /tmp/out.txt" } });
});

test("guard fixtures: OpenCode raw V2 and normalized payload", () => {
  assertBlocked(payloadFile("opencode-v2-tool-before-rm.json"), /recursive delete of root/);
  assertBlocked(payloadFile("opencode-normalized-tool-before-rm.json"), /recursive delete of root/);
});

test("guard fixtures: Codex (untested inside live Codex)", () => {
  assertBlocked(payloadFile("codex-pre-tool-use-rm.json"), /recursive delete of root/);
  assertBlocked(payloadFile("codex-pre-tool-use-apply-patch-env.json"), /\.env/);
});

test("guard fixtures: Gemini CLI (untested inside live Gemini CLI)", () => {
  assertBlocked(payloadFile("gemini-before-tool-rm.json"), /recursive delete of root/);
  assertBlocked(payloadFile("gemini-before-tool-env.json"), /\.env/);
});

test("guard exits 0 on empty or invalid stdin", () => {
  assertAllowed("");
  assertAllowed("not json");
});
