import type { Adapter } from "../types.js";
import { claudeAdapter } from "./claude.js";
import { opencodeAdapter } from "./opencode.js";

export const ADAPTERS: Adapter[] = [claudeAdapter, opencodeAdapter];

export const PLANNED_AGENTS = [
  { id: "codex", label: "Codex", note: "planned (hooks.json, requires /hooks trust review)" },
  { id: "gemini", label: "Gemini CLI", note: "planned (settings.json hooks)" },
  { id: "pi", label: "pi", note: "planned (extension API)" },
  { id: "dsh", label: "dsh", note: "planned (no documented hook surface)" },
];

export function getAdapter(id: string): Adapter | undefined {
  return ADAPTERS.find((adapter) => adapter.id === id);
}

export function detectAdapters(home: string): Adapter[] {
  return ADAPTERS.filter((adapter) => adapter.detect(home));
}
