import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeAdapter, claudeSettingsPath } from "../dist/adapters/claude.js";
import { opencodeAdapter, opencodeManifestPath, opencodePluginPath } from "../dist/adapters/opencode.js";
import { shellQuote } from "../dist/recipes.js";
import { backupPath } from "../dist/writer.js";
import { isFile, readJson, root, tempHome, treeOf } from "./helpers.mjs";

function guardSpec(home) {
  return {
    name: "guard",
    description: "Block dangerous tool calls",
    events: {
      "tool.before": [`node ${home}/.add-hook/recipes/guard/guard.mjs`],
    },
  };
}

test("claude: fixture home install -> compare, install twice = one, remove restores", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = claudeSettingsPath(home);
  const original = readFileSync(file, "utf8");
  const spec = guardSpec(home);

  const first = claudeAdapter.install(home, spec);
  assert.equal(first.changed, true);
  assert.deepEqual(readJson(file), {
    theme: "dark",
    hooks: {
      PreToolUse: [{ hooks: [{ type: "command", command: spec.events["tool.before"][0] }] }],
    },
  });
  assert.equal(readFileSync(backupPath(file), "utf8"), original);

  const second = claudeAdapter.install(home, spec);
  assert.equal(second.changed, false);
  assert.equal(readJson(file).hooks.PreToolUse.length, 1);
  assert.deepEqual(claudeAdapter.list(home), [{ name: "guard", events: ["tool.before"] }]);

  const removed = claudeAdapter.remove(home, "guard");
  assert.equal(removed.changed, true);
  assert.equal(readFileSync(file, "utf8"), original);
  assert.equal(existsSync(backupPath(file)), false);
  assert.deepEqual(claudeAdapter.list(home), []);
});

test("claude: install on empty home creates and remove deletes settings", (t) => {
  const home = tempHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = claudeSettingsPath(home);
  const spec = {
    name: "notify",
    events: {
      "session.stop": [`node ${home}/.add-hook/recipes/notify/notify.mjs`],
      notification: [`node ${home}/.add-hook/recipes/notify/notify.mjs`],
    },
  };
  claudeAdapter.install(home, spec);
  assert.equal(readJson(file).hooks.Stop.length, 1);
  assert.equal(readJson(file).hooks.Notification.length, 1);
  // Reinstalling updates without duplicating.
  claudeAdapter.install(home, spec);
  assert.equal(readJson(file).hooks.Stop.length, 1);
  claudeAdapter.remove(home, "notify");
  assert.equal(existsSync(file), false);
});

test("claude: dry-run reports changes but writes nothing", (t) => {
  const home = tempHome("claude");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const before = treeOf(home);
  const result = claudeAdapter.install(home, guardSpec(home), { dryRun: true });
  assert.equal(result.changed, true);
  assert.equal(result.changes.length, 1);
  assert.deepEqual(treeOf(home), before);
});

test("opencode: fixture home install -> compare, install twice = one, remove restores", (t) => {
  const home = tempHome("opencode");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const manifestFile = opencodeManifestPath(home);
  const pluginFile = opencodePluginPath(home);
  const spec = guardSpec(home);

  const first = opencodeAdapter.install(home, spec);
  assert.equal(first.changed, true);
  assert.deepEqual(readJson(manifestFile), {
    version: 1,
    recipes: { guard: { events: { "tool.before": [`node ${home}/.add-hook/recipes/guard/guard.mjs`] } } },
  });
  const plugin = readFileSync(pluginFile, "utf8");
  assert.match(plugin, /Plugin\.define/);
  assert.match(plugin, /ctx\.tool\.hook\("execute\.before"/);
  assert.ok(plugin.includes(JSON.stringify(manifestFile)));
  assert.equal(isFile(join(home, ".config", "opencode", "opencode.json")), true);
  const installedTree = treeOf(home);

  const second = opencodeAdapter.install(home, spec);
  assert.equal(second.changed, false);
  assert.equal(Object.keys(readJson(manifestFile).recipes).length, 1);
  assert.deepEqual(treeOf(home), installedTree);
  assert.deepEqual(opencodeAdapter.list(home), [{ name: "guard", events: ["tool.before"] }]);

  const removed = opencodeAdapter.remove(home, "guard");
  assert.equal(removed.changed, true);
  assert.equal(existsSync(manifestFile), false);
  assert.equal(existsSync(pluginFile), false);
  assert.deepEqual(opencodeAdapter.list(home), []);
  assert.equal(isFile(join(home, ".config", "opencode", "opencode.json")), true);
});

test("opencode: dry-run reports changes but writes nothing", (t) => {
  const home = tempHome("opencode");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const before = treeOf(home);
  const result = opencodeAdapter.install(home, guardSpec(home), { dryRun: true });
  assert.equal(result.changed, true);
  assert.equal(result.changes.length, 2);
  assert.deepEqual(treeOf(home), before);
});

test("opencode: generated plugin registers execute.before and guard blocks through it", async (t) => {
  const home = tempHome("opencode");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const guard = join(root, "dist", "recipes", "guard", "guard.mjs");
  const command = `${shellQuote(process.execPath)} ${shellQuote(guard)}`;
  opencodeAdapter.install(home, {
    name: "guard",
    events: { "tool.before": [command] },
  });
  const source = readFileSync(opencodePluginPath(home), "utf8").replace(
    'import { Plugin } from "@opencode/plugin"',
    "const Plugin = { define: (definition) => definition }",
  );
  const runner = join(home, "plugin-runner.mjs");
  writeFileSync(runner, source, "utf8");
  const mod = await import(pathToFileURL(runner).href);
  const hooks = new Map();
  const ctx = {
    tool: {
      hook: async (name, callback) => {
        hooks.set(name, callback);
        return { dispose: async () => {} };
      },
    },
    session: { hook: async () => ({ dispose: async () => {} }) },
    event: { subscribe: () => ({}) },
  };
  await mod.default.setup(ctx);
  const before = hooks.get("execute.before");
  assert.equal(typeof before, "function");
  await assert.rejects(
    () => before({ tool: "bash", input: { command: "rm -rf /" }, sessionID: "s1" }),
    /blocked/,
  );
  await before({ tool: "bash", input: { command: "ls" }, sessionID: "s1" });
});

test("opencode: multiple recipes share one manifest and plugin", (t) => {
  const home = tempHome("opencode");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  opencodeAdapter.install(home, guardSpec(home));
  opencodeAdapter.install(home, {
    name: "notify",
    events: { "session.stop": [`node ${home}/.add-hook/recipes/notify/notify.mjs`] },
  });
  assert.deepEqual(
    opencodeAdapter.list(home).map((hook) => hook.name).sort(),
    ["guard", "notify"],
  );
  opencodeAdapter.remove(home, "guard");
  assert.deepEqual(opencodeAdapter.list(home), [{ name: "notify", events: ["session.stop"] }]);
  assert.equal(existsSync(opencodePluginPath(home)), true);
  opencodeAdapter.remove(home, "notify");
  assert.equal(existsSync(opencodePluginPath(home)), false);
  assert.equal(existsSync(opencodeManifestPath(home)), false);
});
