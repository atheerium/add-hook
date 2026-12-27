import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isCanonicalEvent, type CanonicalEvent, type EventCommands, type HookSpec, type RecipeDefinition } from "./types.js";
import { recipeInstallDir } from "./state.js";

const RECIPE_ORDER = ["notify", "guard", "format", "log"];

export function recipeSourceDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "recipes");
}

export function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function loadRecipes(): RecipeDefinition[] {
  const root = recipeSourceDir();
  if (!existsSync(root)) return [];
  const dirs = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  dirs.sort((a, b) => {
    const ia = RECIPE_ORDER.indexOf(a);
    const ib = RECIPE_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    return a.localeCompare(b);
  });
  const recipes: RecipeDefinition[] = [];
  for (const name of dirs) {
    const dir = join(root, name);
    const file = join(dir, "recipe.json");
    if (!existsSync(file)) continue;
    const raw = JSON.parse(readFileSync(file, "utf8")) as {
      name?: string;
      description?: string;
      events?: Record<string, unknown>;
    };
    const events: EventCommands = {};
    for (const [event, commands] of Object.entries(raw.events ?? {})) {
      if (!isCanonicalEvent(event)) {
        throw new Error(`Recipe ${name} uses unknown event "${event}"`);
      }
      if (!Array.isArray(commands) || commands.some((c) => typeof c !== "string")) {
        throw new Error(`Recipe ${name} event "${event}" must be an array of command strings`);
      }
      if (commands.length > 0) events[event] = commands as string[];
    }
    recipes.push({
      name: raw.name ?? name,
      description: raw.description ?? "",
      events,
      dir,
    });
  }
  return recipes;
}

export function getRecipe(name: string): RecipeDefinition | undefined {
  return loadRecipes().find((recipe) => recipe.name === name);
}

export function resolveCommand(template: string, installDir: string, vars: Record<string, string> = {}): string {
  let command = template
    .replaceAll("{node}", shellQuote(process.execPath))
    .replaceAll("{dir}", shellQuote(installDir))
    .replace(/\{script:([^}]+)\}/g, (_match, script: string) => shellQuote(join(installDir, script)));
  for (const [key, value] of Object.entries(vars)) {
    command = command.replaceAll(`{${key}}`, shellQuote(value));
  }
  return command;
}

export function resolveSpec(home: string, spec: HookSpec, vars: Record<string, string> = {}): HookSpec {
  const installDir = recipeInstallDir(home, spec.name);
  const events: EventCommands = {};
  for (const [event, commands] of Object.entries(spec.events) as [CanonicalEvent, string[]][]) {
    events[event] = commands.map((command) => resolveCommand(command, installDir, vars));
  }
  return { ...spec, events };
}

export function materializeRecipe(
  home: string,
  recipe: RecipeDefinition,
  resolvedSpec: HookSpec,
  dryRun = false,
): string {
  const installDir = recipeInstallDir(home, recipe.name);
  if (dryRun) return installDir;
  rmSync(installDir, { recursive: true, force: true });
  mkdirSync(installDir, { recursive: true });
  if (existsSync(recipe.dir)) {
    cpSync(recipe.dir, installDir, { recursive: true });
  }
  writeFileSync(
    join(installDir, "recipe.json"),
    `${JSON.stringify({ name: resolvedSpec.name, description: resolvedSpec.description, events: resolvedSpec.events }, null, 2)}\n`,
    "utf8",
  );
  return installDir;
}

export function materializeCustom(
  home: string,
  event: CanonicalEvent,
  userCommand: string,
  dryRun = false,
): HookSpec {
  const installDir = recipeInstallDir(home, "custom");
  const scriptPath = join(installDir, "custom.sh");
  const command = `sh ${shellQuote(scriptPath)}`;
  const spec: HookSpec = {
    name: "custom",
    description: `Custom command on ${event}`,
    events: { [event]: [command] },
  };
  if (!dryRun) {
    rmSync(installDir, { recursive: true, force: true });
    mkdirSync(installDir, { recursive: true });
    writeFileSync(scriptPath, `#!/bin/sh\n${userCommand}\n`, { encoding: "utf8", mode: 0o755 });
    writeFileSync(
      join(installDir, "recipe.json"),
      `${JSON.stringify({ name: "custom", description: spec.description, events: spec.events, command: userCommand }, null, 2)}\n`,
      "utf8",
    );
  }
  return spec;
}
