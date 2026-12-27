export const CANONICAL_EVENTS = [
  "session.start",
  "prompt.submit",
  "tool.before",
  "tool.after",
  "session.stop",
  "notification",
] as const;

export type CanonicalEvent = (typeof CANONICAL_EVENTS)[number];

export function isCanonicalEvent(value: string): value is CanonicalEvent {
  return (CANONICAL_EVENTS as readonly string[]).includes(value);
}

export type EventCommands = Partial<Record<CanonicalEvent, string[]>>;

export interface HookSpec {
  name: string;
  description?: string;
  /** Canonical event -> shell commands to run for that event. */
  events: EventCommands;
}

export interface AdapterOptions {
  dryRun?: boolean;
}

export interface InstalledHook {
  name: string;
  events: CanonicalEvent[];
}

export interface AdapterResult {
  agent: string;
  changed: boolean;
  changes: FileChange[];
}

export interface FileChange {
  path: string;
  before: string | null;
  after: string | null;
}

export interface Adapter {
  id: string;
  label: string;
  detect(home: string): boolean;
  install(home: string, hookSpec: HookSpec, opts?: AdapterOptions): AdapterResult;
  remove(home: string, name: string, opts?: AdapterOptions): AdapterResult;
  list(home: string): InstalledHook[];
}

export interface RecipeDefinition extends HookSpec {
  /** Source directory containing recipe.json and scripts. */
  dir: string;
}
