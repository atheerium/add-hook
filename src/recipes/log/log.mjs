#!/usr/bin/env node
// add-hook log: append the hook payload to a jsonl file (opt-in payload logging).
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index !== -1 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

const file = resolve(argValue("--file", `${homedir()}/.add-hook/log.jsonl`));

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

const payload = readPayload();
const record = {
  time: new Date().toISOString(),
  recipe: payload.recipe ?? null,
  event: payload.event ?? payload.hook_event_name ?? null,
  tool: payload.tool_name ?? payload.tool ?? null,
  payload,
};

try {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(record)}\n`, "utf8");
} catch {
  // logging must never break the agent
}
process.exit(0);
