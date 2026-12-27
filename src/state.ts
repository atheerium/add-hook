import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { EventCommands } from "./types.js";

export interface RecipeState {
  name: string;
  description?: string;
  events: EventCommands;
  installedAt: string;
  agents: string[];
}

export interface AddHookState {
  version: 1;
  recipes: Record<string, RecipeState>;
}

export function addHookDir(home: string): string {
  return join(home, ".add-hook");
}

export function stateFilePath(home: string): string {
  return join(addHookDir(home), "state.json");
}

export function recipeInstallDir(home: string, name: string): string {
  return join(addHookDir(home), "recipes", name);
}

export function loadState(home: string): AddHookState {
  const file = stateFilePath(home);
  if (!existsSync(file)) return { version: 1, recipes: {} };
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<AddHookState>;
    return {
      version: 1,
      recipes: parsed.recipes && typeof parsed.recipes === "object" ? parsed.recipes : {},
    };
  } catch {
    return { version: 1, recipes: {} };
  }
}

export function saveState(home: string, state: AddHookState, dryRun = false): void {
  if (dryRun) return;
  const file = stateFilePath(home);
  if (Object.keys(state.recipes).length === 0) {
    if (existsSync(file)) rmSync(file, { force: true });
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export function removeEmptyDirs(home: string, recipeName?: string): void {
  if (recipeName) rmSync(recipeInstallDir(home, recipeName), { recursive: true, force: true });
  const dirs = [
    join(addHookDir(home), "recipes"),
    join(addHookDir(home), "adapters"),
    addHookDir(home),
  ];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    try {
      rmdirSync(dir);
    } catch {
      // not empty; keep it
    }
  }
}
