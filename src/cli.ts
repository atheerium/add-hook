import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mri from "mri";
import pc from "picocolors";
import { ADAPTERS, PLANNED_AGENTS, detectAdapters, getAdapter } from "./adapters/index.js";
import {
  getRecipe,
  loadRecipes,
  materializeCustom,
  materializeRecipe,
  resolveSpec,
} from "./recipes.js";
import { loadState, removeEmptyDirs, saveState } from "./state.js";
import { isCanonicalEvent, type Adapter, type AdapterResult, type CanonicalEvent, type HookSpec } from "./types.js";
import { renderDiff } from "./writer.js";

interface CliArgs {
  _: (string | number)[];
  help?: boolean;
  version?: boolean;
  json?: boolean;
  "dry-run"?: boolean;
  home?: string;
  agent?: string;
  file?: string;
  event?: string;
  command?: string;
}

function version(): string {
  try {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: string };
    return pkg.version ?? "0.1.0";
  } catch {
    return "0.1.0";
  }
}

function helpText(): string {
  return `add-hook: install a hook into every coding agent on your machine

Usage:
  add-hook list
  add-hook <recipe> [options]
  add-hook custom --event <event> --command "<command>"
  add-hook status
  add-hook remove <name>

Recipes:
  notify   desktop notification when the agent finishes or needs input
  guard    block dangerous tool calls (rm -rf /, force push, .env writes)
  format   format the file the agent just edited (prettier/dprint if present)
  log      append tool calls to a jsonl log (--file <path>)
  custom   run your own command on one canonical event

Canonical events:
  session.start, prompt.submit, tool.before, tool.after, session.stop, notification

Global options:
  --home <dir>        treat <dir> as HOME (never touches the real HOME)
  --agent <a,b>       limit to agent ids (claude, opencode)
  --dry-run           show changes without writing anything
  --json              machine-readable output
  -h, --help          show this help
  -v, --version       show version

Supported agents: claude, opencode. Planned: ${PLANNED_AGENTS.map((a) => a.id).join(", ")}.
`;
}

function parseArgs(argv: string[]): CliArgs {
  return mri(argv, {
    boolean: ["dry-run", "json", "help", "version"],
    string: ["home", "agent", "file", "event", "command"],
    alias: { h: "help", v: "version" },
  }) as CliArgs;
}

function resolveHome(args: CliArgs): string {
  return args.home ? resolve(args.home) : homedir();
}

function selectedAgents(args: CliArgs, home: string, mode: "install" | "remove"): Adapter[] {
  if (args.agent) {
    const ids = args.agent
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const adapters: Adapter[] = [];
    for (const id of ids) {
      const adapter = getAdapter(id);
      if (!adapter) {
        const planned = PLANNED_AGENTS.find((agent) => agent.id === id);
        if (planned) throw new Error(`Agent "${id}" is planned but not supported in v0.1`);
        throw new Error(`Unknown agent "${id}". Supported: ${ADAPTERS.map((a) => a.id).join(", ")}`);
      }
      adapters.push(adapter);
    }
    if (adapters.length === 0) throw new Error("No agents selected");
    return adapters;
  }
  if (mode === "install") {
    const detected = detectAdapters(home);
    if (detected.length === 0) {
      throw new Error(
        `No supported agents detected under ${home} (looked for .claude and .config/opencode). ` +
          `Pass --agent ${ADAPTERS.map((a) => a.id).join(",")} to install anyway.`,
      );
    }
    return detected;
  }
  return ADAPTERS;
}

function printChanges(results: AdapterResult[], home: string, dryRun: boolean): void {
  const changes = results.flatMap((result) => result.changes.map((change) => ({ agent: result.agent, change })));
  if (changes.length === 0) return;
  for (const { agent, change } of changes) {
    const diff = renderDiff(change, home);
    if (diff) {
      process.stdout.write(`${pc.dim(`[${agent}]`)} ${dryRun ? pc.yellow("would change") : pc.green("changed")} ${change.path}\n`);
      process.stdout.write(diff);
    }
  }
}

function jsonOut(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function cmdList(args: CliArgs, home: string): number {
  const recipes = loadRecipes();
  const remaining = recipes.map((recipe) => recipe.name);
  if (!remaining.includes("custom")) remaining.push("custom");
  const agents = ADAPTERS.map((adapter) => ({
    id: adapter.id,
    label: adapter.label,
    detected: adapter.detect(home),
    installed: adapter.list(home),
  }));
  if (args.json) {
    jsonOut({
      home,
      recipes: [
        ...recipes.map((recipe) => ({
          name: recipe.name,
          description: recipe.description,
          events: Object.keys(recipe.events),
        })),
        { name: "custom", description: "Run your own command on one canonical event", events: [] },
      ],
      agents,
      planned: PLANNED_AGENTS,
    });
    return 0;
  }
  process.stdout.write(pc.bold("Recipes\n"));
  for (const recipe of recipes) {
    process.stdout.write(`  ${pc.cyan(recipe.name.padEnd(8))} ${recipe.description}\n`);
    process.stdout.write(`  ${pc.dim("        " + Object.keys(recipe.events).join(", "))}\n`);
  }
  process.stdout.write(`  ${pc.cyan("custom".padEnd(8))} Run your own command on one canonical event\n`);
  process.stdout.write(`\n${pc.bold(`Agents in ${home}`)}\n`);
  for (const agent of agents) {
    const status = agent.detected ? pc.green("detected") : pc.dim("not detected");
    const installed = agent.installed.length
      ? agent.installed.map((hook) => `${hook.name} (${hook.events.join(", ")})`).join("; ")
      : pc.dim("no hooks");
    process.stdout.write(`  ${pc.cyan(agent.id.padEnd(8))} ${agent.label.padEnd(11)} ${status}  ${installed}\n`);
  }
  process.stdout.write(`  ${pc.dim("planned  ")} ${PLANNED_AGENTS.map((a) => `${a.id}: ${a.note}`).join("; ")}\n`);
  return 0;
}

function cmdStatus(args: CliArgs, home: string): number {
  const agents = ADAPTERS.map((adapter) => ({
    id: adapter.id,
    label: adapter.label,
    detected: adapter.detect(home),
    installed: adapter.list(home),
  }));
  const state = loadState(home);
  if (args.json) {
    jsonOut({ home, agents, state });
    return 0;
  }
  process.stdout.write(`Home: ${home}\n`);
  for (const agent of agents) {
    const flag = agent.detected ? pc.green("detected") : pc.dim("not detected");
    process.stdout.write(`${pc.bold(agent.id)} (${agent.label}) - ${flag}\n`);
    if (agent.installed.length === 0) {
      process.stdout.write(`  ${pc.dim("no add-hook recipes installed")}\n`);
      continue;
    }
    for (const hook of agent.installed) {
      process.stdout.write(`  ${pc.cyan(hook.name)}: ${hook.events.join(", ")}\n`);
    }
  }
  const stateNames = Object.keys(state.recipes);
  if (stateNames.length) {
    process.stdout.write(`${pc.bold("State")}: ${stateNames.join(", ")}\n`);
  }
  return 0;
}

function cmdInstall(name: string, args: CliArgs, home: string): number {
  const dryRun = Boolean(args["dry-run"]);

  let spec: HookSpec;
  let sourceRecipe: ReturnType<typeof getRecipe> = undefined;
  if (name === "custom") {
    if (!args.event) throw new Error("custom requires --event <canonical event>");
    if (!isCanonicalEvent(args.event)) {
      throw new Error(
        `Unknown event "${args.event}". Canonical events: session.start, prompt.submit, tool.before, tool.after, session.stop, notification`,
      );
    }
    if (!args.command) throw new Error("custom requires --command \"<command>\"");
    spec = materializeCustom(home, args.event as CanonicalEvent, args.command, dryRun);
  } else {
    sourceRecipe = getRecipe(name);
    if (!sourceRecipe) {
      throw new Error(`Unknown recipe "${name}". Try: ${loadRecipes().map((r) => r.name).join(", ")}, custom`);
    }
    const vars: Record<string, string> = {};
    if (name === "log") {
      const logFile = args.file ? resolve(args.file) : join(home, ".add-hook", "log.jsonl");
      vars.logFile = logFile;
    }
    spec = resolveSpec(home, sourceRecipe, vars);
    if (sourceRecipe) materializeRecipe(home, sourceRecipe, spec, dryRun);
  }

  const adapters = selectedAgents(args, home, "install");
  const results: AdapterResult[] = [];
  for (const adapter of adapters) {
    results.push(adapter.install(home, spec, { dryRun }));
  }

  if (!dryRun) {
    const state = loadState(home);
    const previous = state.recipes[name];
    state.recipes[name] = {
      name,
      description: spec.description,
      events: spec.events,
      installedAt: previous?.installedAt ?? new Date().toISOString(),
      agents: adapters.map((adapter) => adapter.id),
    };
    saveState(home, state);
  }

  const changed = results.some((result) => result.changed);
  if (args.json) {
    jsonOut({
      ok: true,
      recipe: name,
      dryRun,
      agents: adapters.map((adapter) => adapter.id),
      changed,
      changes: results.map((result) => ({
        agent: result.agent,
        changes: result.changes,
      })),
    });
    return 0;
  }
  const verb = dryRun ? "would install" : changed ? "installed" : "already installed";
  process.stdout.write(
    `${pc.green(verb)} ${pc.cyan(name)} -> ${adapters.map((a) => a.id).join(", ")}\n`,
  );
  if (changed) printChanges(results, home, dryRun);
  return 0;
}

function cmdRemove(name: string, args: CliArgs, home: string): number {
  const dryRun = Boolean(args["dry-run"]);
  const adapters = selectedAgents(args, home, "remove");
  const results: AdapterResult[] = [];
  for (const adapter of adapters) {
    results.push(adapter.remove(home, name, { dryRun }));
  }
  if (!dryRun) {
    removeEmptyDirs(home, name);
    const state = loadState(home);
    if (name in state.recipes) {
      delete state.recipes[name];
      saveState(home, state);
    }
    removeEmptyDirs(home);
  }
  const changed = results.some((result) => result.changed);
  if (args.json) {
    jsonOut({
      ok: true,
      recipe: name,
      dryRun,
      changed,
      changes: results.map((result) => ({ agent: result.agent, changes: result.changes })),
    });
    return 0;
  }
  const verb = dryRun ? "would remove" : changed ? "removed" : "not installed";
  process.stdout.write(`${pc.green(verb)} ${pc.cyan(name)} from ${adapters.map((a) => a.id).join(", ")}\n`);
  if (changed) printChanges(results, home, dryRun);
  return 0;
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  if (args.version) {
    process.stdout.write(`${version()}\n`);
    return 0;
  }
  const command = typeof args._[0] === "string" ? args._[0] : "";
  if (args.help || command === "help" || command === "") {
    process.stdout.write(helpText());
    return command === "" && !args.help ? 0 : 0;
  }
  const home = resolveHome(args);
  if (command === "list") return cmdList(args, home);
  if (command === "status") return cmdStatus(args, home);
  if (command === "remove") {
    const name = typeof args._[1] === "string" ? args._[1] : "";
    if (!name) throw new Error("remove requires a recipe name");
    return cmdRemove(name, args, home);
  }
  if (command === "custom") return cmdInstall("custom", args, home);
  return cmdInstall(command, args, home);
}

try {
  process.exitCode = main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${pc.red("add-hook:")} ${message}\n`);
  process.exitCode = 1;
}
