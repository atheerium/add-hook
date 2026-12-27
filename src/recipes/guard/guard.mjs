#!/usr/bin/env node
// add-hook guard: reads a tool-call payload on stdin and exits 2 with a reason
// when the call matches a dangerous pattern. A seatbelt, not a sandbox.
import { readFileSync } from "node:fs";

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

function block(reason) {
  process.stderr.write(`add-hook guard: blocked: ${reason}\n`);
  process.exit(2);
}

function splitSegments(command) {
  return String(command)
    .split(/\s*(?:&&|\|\||[;|\n])\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function segmentsOf(command) {
  return splitSegments(command).map((segment) =>
    segment.split(/\s+/).map((token) => token.replace(/^["']|["']$/g, "")),
  );
}

function isRootTarget(token) {
  const cleaned = token.replace(/["']/g, "");
  return cleaned === "/" || /^\/+\*?$/.test(cleaned) || cleaned === "/.";
}

function dangerousRm(command) {
  for (const tokens of segmentsOf(command)) {
    for (let i = 0; i < tokens.length; i += 1) {
      const base = tokens[i].split("/").pop();
      if (base !== "rm") continue;
      let recursive = false;
      let force = false;
      const targets = [];
      for (let j = i + 1; j < tokens.length; j += 1) {
        const token = tokens[j];
        if (token === "--") continue;
        if (token.startsWith("--")) {
          if (token === "--recursive") recursive = true;
          if (token === "--force") force = true;
          continue;
        }
        if (token.startsWith("-") && token.length > 1) {
          if (/[rR]/.test(token)) recursive = true;
          if (/f/.test(token)) force = true;
          continue;
        }
        targets.push(token);
      }
      if (recursive && force && targets.some(isRootTarget)) {
        return `recursive delete of root (${command.trim()})`;
      }
    }
  }
  return null;
}

function forcePush(command) {
  for (const tokens of segmentsOf(command)) {
    const gitIndex = tokens.findIndex((token) => token.split("/").pop() === "git");
    if (gitIndex === -1) continue;
    const rest = tokens.slice(gitIndex + 1);
    if (!rest.includes("push")) continue;
    const forced = rest.some(
      (token) =>
        token === "-f" ||
        /^-[A-Za-z]*f[A-Za-z]*$/.test(token) ||
        token.startsWith("--force"),
    );
    if (forced) return `force push (${command.trim()})`;
  }
  return null;
}

function envPath(path) {
  const cleaned = String(path).replace(/["']/g, "").trim();
  if (!cleaned) return false;
  const base = cleaned.split(/[\\/]/).pop() || "";
  return base === ".env" || base.startsWith(".env.");
}

function envWriteInBash(command) {
  const text = String(command);
  const target = String.raw`['"]?(?:[^\s'"]*[\\/])?\.env(?:\.[A-Za-z0-9_.-]+)?['"]?`;
  const redirect = new RegExp(String.raw`(?:^|[^<>])>{1,2}\s*${target}(?=\s|$|[;&|])`);
  if (redirect.test(text)) return true;
  const tee = new RegExp(String.raw`\btee\b[^;&|]*\s${target}(?=\s|$|[;&|])`);
  if (tee.test(text)) return true;
  const sed = new RegExp(String.raw`\bsed\b[^;&|]*\s-i[^;&|]*\s${target}(?=\s|$|[;&|])`);
  if (sed.test(text)) return true;
  const copy = new RegExp(String.raw`\b(?:cp|mv|install)\b[^;&|]*\s${target}(?=\s|$|[;&|])`);
  if (copy.test(text)) return true;
  return false;
}

function patchTouchesEnv(text) {
  const matches = String(text).matchAll(/^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$/gm);
  for (const match of matches) {
    if (envPath(match[1].trim())) return true;
  }
  return false;
}

const payload = readPayload();
const toolName = String(payload.tool_name ?? payload.tool ?? payload.toolName ?? "").toLowerCase();
const rawInput = payload.tool_input ?? payload.input ?? payload.toolInput ?? {};
const toolInput = typeof rawInput === "string" ? { command: rawInput } : rawInput;
const command = typeof toolInput.command === "string" ? toolInput.command : "";
const filePath =
  toolInput.file_path ?? toolInput.filePath ?? toolInput.path ?? toolInput.target_file ?? toolInput.absolute_path;

const rmReason = dangerousRm(command);
if (rmReason) block(rmReason);

const pushReason = forcePush(command);
if (pushReason) block(pushReason);

if (command && envWriteInBash(command)) {
  block(`write to .env via shell (${command.trim()})`);
}

if (toolName === "apply_patch" && command && patchTouchesEnv(command)) {
  block("patch writes .env");
}

if (filePath && envPath(filePath)) {
  const readOnly = ["read", "read_file", "view", "cat", "glob", "grep", "list", "ls"];
  if (!readOnly.includes(toolName)) {
    block(`write to .env file (${String(filePath)})`);
  }
}

process.exit(0);
