import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  Adapter,
  AdapterOptions,
  AdapterResult,
  CanonicalEvent,
  FileChange,
  HookSpec,
  InstalledHook,
} from "../types.js";
import { CANONICAL_EVENTS } from "../types.js";
import { applyChanges, readIfExists } from "../writer.js";
import { recipeInstallDir } from "../state.js";

const CLAUDE_EVENT: Record<CanonicalEvent, string> = {
  "session.start": "SessionStart",
  "prompt.submit": "UserPromptSubmit",
  "tool.before": "PreToolUse",
  "tool.after": "PostToolUse",
  "session.stop": "Stop",
  notification: "Notification",
};

const REVERSE_EVENT = Object.fromEntries(
  Object.entries(CLAUDE_EVENT).map(([canonical, claude]) => [claude, canonical]),
) as Record<string, CanonicalEvent>;

interface HookHandler {
  type: string;
  command: string;
  [key: string]: unknown;
}

interface MatcherGroup {
  matcher?: string;
  hooks?: HookHandler[];
  [key: string]: unknown;
}

interface ClaudeSettings {
  hooks?: Record<string, MatcherGroup[]>;
  [key: string]: unknown;
}

export function claudeSettingsPath(home: string): string {
  return join(home, ".claude", "settings.json");
}

function markerDir(home: string): string {
  return join(home, ".add-hook", "recipes");
}

function commandForRecipe(command: string, home: string): string | null {
  const prefix = `${markerDir(home)}/`;
  const index = command.indexOf(prefix);
  if (index === -1) return null;
  const rest = command.slice(index + prefix.length);
  const match = rest.match(/^([^/\\'"]+)/);
  return match ? match[1] : null;
}

function readSettings(file: string): ClaudeSettings {
  const raw = readIfExists(file);
  if (raw === null) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as ClaudeSettings;
  } catch (error) {
    throw new Error(`Cannot parse ${file}: ${(error as Error).message}`);
  }
}

function stripRecipe(settings: ClaudeSettings, home: string, name: string): void {
  if (!settings.hooks) return;
  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) continue;
    const keptGroups: MatcherGroup[] = [];
    for (const group of groups) {
      const hooks = Array.isArray(group.hooks) ? group.hooks : [];
      const keptHooks = hooks.filter((handler) => {
        if (!handler || typeof handler.command !== "string") return true;
        return commandForRecipe(handler.command, home) !== name;
      });
      if (keptHooks.length !== hooks.length) {
        if (keptHooks.length > 0) keptGroups.push({ ...group, hooks: keptHooks });
      } else {
        keptGroups.push(group);
      }
    }
    if (keptGroups.length > 0) settings.hooks[event] = keptGroups;
    else delete settings.hooks[event];
  }
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
}

function serialize(settings: ClaudeSettings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

function changeFor(file: string, before: string | null, settings: ClaudeSettings): FileChange {
  const isEmpty = Object.keys(settings).length === 0;
  if (isEmpty) {
    return { path: file, before, after: null };
  }
  return { path: file, before, after: serialize(settings) };
}

export const claudeAdapter: Adapter = {
  id: "claude",
  label: "Claude Code",
  detect(home: string): boolean {
    return existsSync(join(home, ".claude"));
  },
  install(home: string, hookSpec: HookSpec, opts: AdapterOptions = {}): AdapterResult {
    const file = claudeSettingsPath(home);
    const before = readIfExists(file);
    const settings = readSettings(file);
    stripRecipe(settings, home, hookSpec.name);
    const hooks = (settings.hooks ??= {});
    for (const [canonical, commands] of Object.entries(hookSpec.events) as [CanonicalEvent, string[]][]) {
      if (!commands || commands.length === 0) continue;
      const claudeEvent = CLAUDE_EVENT[canonical];
      if (!claudeEvent) continue;
      const groups = (hooks[claudeEvent] ??= []);
      for (const command of commands) {
        groups.push({ hooks: [{ type: "command", command }] });
      }
    }
    const change = changeFor(file, before, settings);
    const changes = change.before === change.after ? [] : [change];
    applyChanges(changes, opts);
    return { agent: this.id, changed: changes.length > 0, changes };
  },
  remove(home: string, name: string, opts: AdapterOptions = {}): AdapterResult {
    const file = claudeSettingsPath(home);
    const before = readIfExists(file);
    if (before === null) return { agent: this.id, changed: false, changes: [] };
    const settings = readSettings(file);
    stripRecipe(settings, home, name);
    const change = changeFor(file, before, settings);
    const changes = change.before === change.after ? [] : [change];
    applyChanges(changes, opts);
    return { agent: this.id, changed: changes.length > 0, changes };
  },
  list(home: string): InstalledHook[] {
    const file = claudeSettingsPath(home);
    const raw = readIfExists(file);
    if (raw === null) return [];
    let settings: ClaudeSettings;
    try {
      settings = JSON.parse(raw) as ClaudeSettings;
    } catch {
      return [];
    }
    const found = new Map<string, Set<CanonicalEvent>>();
    for (const [claudeEvent, groups] of Object.entries(settings.hooks ?? {})) {
      const canonical = REVERSE_EVENT[claudeEvent];
      if (!canonical || !Array.isArray(groups)) continue;
      for (const group of groups) {
        for (const handler of group.hooks ?? []) {
          if (!handler || typeof handler.command !== "string") continue;
          const recipe = commandForRecipe(handler.command, home);
          if (!recipe) continue;
          const set = found.get(recipe) ?? new Set<CanonicalEvent>();
          set.add(canonical);
          found.set(recipe, set);
        }
      }
    }
    return [...found.entries()].map(([name, events]) => ({
      name,
      events: CANONICAL_EVENTS.filter((event) => events.has(event)),
    }));
  },
};

export function claudeRecipeDir(home: string, name: string): string {
  return recipeInstallDir(home, name);
}
