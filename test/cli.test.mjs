import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { root, runCli, tempHome, treeOf } from "./helpers.mjs";
import { claudeSettingsPath } from "../dist/adapters/claude.js";
import { opencodeManifestPath, opencodePluginPath } from "../dist/adapters/opencode.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function bothAgentsHome() {
  const home = tempHome();
  cpSync(join(root, "test", "fixtures", "homes", "claude", ".claude"), join(home, ".claude"), { recursive: true });
  mkdirSync(join(home, ".config"), { recursive: true });
  cpSync(
    join(root, "test", "fixtures", "homes", "opencode", ".config", "opencode"),
    join(home, ".config", "opencode"),
    { recursive: true },
  );
  return home;
}

test("cli: list --json shows recipes and detected agents", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = runCli(["list", "--json", "--home", home]);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.deepEqual(
    data.recipes.map((recipe) => recipe.name),
    ["notify", "guard", "format", "log", "custom"],
  );
  const claude = data.agents.find((agent) => agent.id === "claude");
  const opencode = data.agents.find((agent) => agent.id === "opencode");
  assert.equal(claude.detected, true);
  assert.equal(opencode.detected, false);
  assert.ok(data.planned.some((agent) => agent.id === "codex"));
});

test("cli: --dry-run install writes nothing and prints a diff", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const before = treeOf(home);
  const settingsBefore = readFileSync(claudeSettingsPath(home), "utf8");
  const result = runCli(["guard", "--dry-run", "--home", home]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /would install guard/);
  assert.match(result.stdout, /^\+.*PreToolUse/m);
  assert.deepEqual(treeOf(home), before);
  assert.equal(readFileSync(claudeSettingsPath(home), "utf8"), settingsBefore);
});

test("cli: install guard into fixtures, status shows it, install twice is idempotent", (t) => {
  const home = bothAgentsHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const first = runCli(["guard", "--json", "--home", home]);
  assert.equal(first.status, 0, first.stderr);
  const firstData = JSON.parse(first.stdout);
  assert.equal(firstData.changed, true);
  assert.deepEqual(firstData.agents, ["claude", "opencode"]);

  assert.equal(existsSync(join(home, ".add-hook", "recipes", "guard", "guard.mjs")), true);
  assert.equal(existsSync(claudeSettingsPath(home)), true);
  assert.equal(existsSync(opencodePluginPath(home)), true);
  assert.equal(existsSync(opencodeManifestPath(home)), true);
  assert.equal(existsSync(join(home, ".add-hook", "state.json")), true);
  assert.equal(existsSync(join(home, ".claude", "settings.json.add-hook.bak")), true);

  const second = runCli(["guard", "--json", "--home", home]);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.parse(second.stdout).changed, false);

  const status = runCli(["status", "--json", "--home", home]);
  assert.equal(status.status, 0, status.stderr);
  const statusData = JSON.parse(status.stdout);
  for (const id of ["claude", "opencode"]) {
    const agent = statusData.agents.find((entry) => entry.id === id);
    assert.equal(agent.detected, true);
    assert.deepEqual(agent.installed, [{ name: "guard", events: ["tool.before"] }]);
  }
  assert.deepEqual(Object.keys(statusData.state.recipes), ["guard"]);
});

test("cli: install then remove restores fixture home exactly", (t) => {
  const home = bothAgentsHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const before = treeOf(home);

  assert.equal(runCli(["guard", "--home", home]).status, 0);
  assert.equal(runCli(["log", "--home", home, "--file", join(home, "calls.jsonl")]).status, 0);
  assert.equal(runCli(["notify", "--home", home]).status, 0);
  assert.equal(runCli(["format", "--home", home]).status, 0);
  for (const name of ["guard", "log", "notify", "format"]) {
    const removed = runCli(["remove", name, "--home", home]);
    assert.equal(removed.status, 0, removed.stderr);
  }
  assert.deepEqual(treeOf(home), before);
});

test("cli: custom event/command installs a wrapper and can be removed", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const before = treeOf(home);
  const installed = runCli([
    "custom",
    "--event",
    "tool.before",
    "--command",
    "my-check.sh --strict",
    "--home",
    home,
  ]);
  assert.equal(installed.status, 0, installed.stderr);
  const settings = JSON.parse(readFileSync(claudeSettingsPath(home), "utf8"));
  const command = settings.hooks.PreToolUse[0].hooks[0].command;
  assert.match(command, /\.add-hook\/recipes\/custom\/custom\.sh/);
  const script = readFileSync(join(home, ".add-hook", "recipes", "custom", "custom.sh"), "utf8");
  assert.match(script, /my-check\.sh --strict/);

  const invalid = runCli(["custom", "--event", "tool.before", "--command", "x", "--home", home, "--dry-run"]);
  assert.equal(invalid.status, 0);

  const removed = runCli(["remove", "custom", "--home", home]);
  assert.equal(removed.status, 0, removed.stderr);
  assert.deepEqual(treeOf(home), before);
});

test("cli: custom rejects unknown events and missing options", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const badEvent = runCli(["custom", "--event", "tool.explode", "--command", "x", "--home", home]);
  assert.notEqual(badEvent.status, 0);
  assert.match(badEvent.stderr, /Unknown event/);
  const noCommand = runCli(["custom", "--event", "tool.before", "--home", home]);
  assert.notEqual(noCommand.status, 0);
  assert.match(noCommand.stderr, /--command/);
});

test("cli: log bakes the chosen file path and default path stays inside --home", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));

  assert.equal(runCli(["log", "--home", home]).status, 0);
  let settings = JSON.parse(readFileSync(claudeSettingsPath(home), "utf8"));
  const defaultCommand = settings.hooks.PreToolUse[0].hooks[0].command;
  assert.ok(defaultCommand.includes(join(home, ".add-hook", "log.jsonl")));

  const customFile = join(home, "logs", "calls.jsonl");
  assert.equal(runCli(["log", "--home", home, "--file", customFile]).status, 0);
  settings = JSON.parse(readFileSync(claudeSettingsPath(home), "utf8"));
  assert.equal(settings.hooks.PreToolUse.length, 1);
  assert.ok(settings.hooks.PreToolUse[0].hooks[0].command.includes(customFile));
});

test("cli: --agent limits installation to selected agents", (t) => {
  const home = bothAgentsHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = runCli(["guard", "--agent", "opencode", "--json", "--home", home]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).agents, ["opencode"]);
  assert.deepEqual(JSON.parse(readFileSync(claudeSettingsPath(home), "utf8")), { theme: "dark" });
  assert.equal(existsSync(opencodePluginPath(home)), true);
});

test("cli: errors are clear for unknown recipe, unknown agent, planned agent", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const unknownRecipe = runCli(["nope", "--home", home]);
  assert.notEqual(unknownRecipe.status, 0);
  assert.match(unknownRecipe.stderr, /Unknown recipe/);
  const unknownAgent = runCli(["guard", "--agent", "nope", "--home", home]);
  assert.notEqual(unknownAgent.status, 0);
  assert.match(unknownAgent.stderr, /Unknown agent/);
  const plannedAgent = runCli(["guard", "--agent", "codex", "--home", home]);
  assert.notEqual(plannedAgent.status, 0);
  assert.match(plannedAgent.stderr, /planned/);
});

test("cli: no agents detected fails clearly without --agent", (t) => {
  const home = tempHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = runCli(["guard", "--home", home]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /No supported agents detected/);
});

test("cli: human list/status/help/version render", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.match(runCli(["list", "--home", home]).stdout, /guard/);
  assert.match(runCli(["status", "--home", home]).stdout, /claude/);
  assert.match(runCli(["--help"]).stdout, /Usage:/);
  assert.match(runCli(["--version"]).stdout, new RegExp(`^${pkg.version.replace(/\./g, "\\.")}`));
});
