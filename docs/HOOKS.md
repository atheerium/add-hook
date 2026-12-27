# Hooks research (2026-12-27)

Findings from current documentation and the versions installed on the dev machine:
Claude Code docs at docs.claude.com/en/docs/claude-code/hooks, OpenCode plugin docs at
opencode.ai/docs/plugins and /docs/build/plugins/server, Codex docs at
developers.openai.com/codex/hooks, Gemini CLI docs at geminicli.com/docs/hooks, and
`pi --help` (pi is extension-based).

## Canonical events in add-hook

`session.start`, `prompt.submit`, `tool.before`, `tool.after`, `session.stop`, `notification`.

## Claude Code (verified, implemented)

- Config: `~/.claude/settings.json` (user scope).
- Shape: event name -> array of matcher groups -> `hooks` array of handlers.
  A matcher group without `matcher` (or `matcher: "*"`) matches every occurrence.
- Command handler: `{ "type": "command", "command": "..." }`. Payload arrives as JSON on stdin.
- `PreToolUse` can block with exit code 2 + reason on stderr, or JSON on stdout:
  `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}`.
- Events used by the adapter:

| add-hook event | Claude Code event |
| --- | --- |
| session.start | SessionStart |
| prompt.submit | UserPromptSubmit |
| tool.before | PreToolUse |
| tool.after | PostToolUse |
| session.stop | Stop |
| notification | Notification |

Config snippet:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "hooks": [
          { "type": "command", "command": "node \"/home/me/.add-hook/recipes/guard/guard.mjs\"" }
        ]
      }
    ]
  }
}
```

Stdin payload fixture (PreToolUse, Bash):

```json
{
  "session_id": "s1",
  "transcript_path": "/home/me/.claude/projects/x/s1.jsonl",
  "cwd": "/repo",
  "hook_event_name": "PreToolUse",
  "tool_name": "Bash",
  "tool_input": { "command": "rm -rf /" }
}
```

## OpenCode (verified, implemented)

- Installed version on this machine: `opencode v2.6.7` (V2 plugin API).
- Global plugin discovery: `~/.config/opencode/plugins/` (direct `.ts` / `.js` files or
  package directories). The docs also list `~/.config/opencode/plugin/` in older notes;
  current docs use `plugins/`.
- V2 plugin shape:

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "example",
  async setup(ctx) {
    await ctx.tool.hook("execute.before", (event) => { /* event.tool, event.input */ })
    await ctx.tool.hook("execute.after", (event) => { /* event.status, event.result/error */ })
    await ctx.session.hook("prompt", (event) => { /* event.prompt.text, event.sessionID */ })
    const controller = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({ types: ["session.idle"], signal: controller.signal })) {
        // ...
      }
    })()
    return () => controller.abort()
  },
})
```

- V1 (`server() { return { "tool.execute.before": ... } }`) is still supported in V1
  compatibility mode, but V2 ignores `server()`. add-hook generates a V2 plugin.
- Public event names verified from the installed 2.6.7 binary and docs: `session.created`,
  `session.idle`, `session.status`, `session.error`, `session.updated`, `session.archived`,
  `session.deleted`, `permission.asked`, `permission.replied`, `message.updated`, etc.
- Event mapping used by the adapter:

| add-hook event | OpenCode surface |
| --- | --- |
| session.start | `ctx.event.subscribe` -> `session.created` |
| prompt.submit | `ctx.session.hook("prompt", ...)` |
| tool.before | `ctx.tool.hook("execute.before", ...)` |
| tool.after | `ctx.tool.hook("execute.after", ...)` |
| session.stop | `ctx.event.subscribe` -> `session.idle` |
| notification | `ctx.event.subscribe` -> `permission.asked` |

- The generated plugin spawns each installed command with the event payload as JSON on
  stdin (normalized to `{agent:"opencode", recipe, event, session_id, tool_name, tool_input}`).
  A non-zero exit from a `tool.before` command throws, which blocks the tool call.
- Note: OpenCode's own V2 tool hook docs show inspection/replacement of input and do not
  document an explicit block API. Throwing is the standard way a plugin aborts an
  operation; this is covered by the plugin-level tests but not exercised inside a live
  OpenCode session (see README "Unverified").

## Codex (planned, not implemented in v0.1)

Current Codex CLI (0.174.0 installed) uses `hooks.json` at `$CODEX_HOME/hooks.json`
(`~/.codex/hooks.json`) or inline `[hooks]` in `config.toml`. Events: `SessionStart`,
`UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PermissionRequest`, `Stop`,
`SessionEnd`, `SubagentStart`, `SubagentStop`, `PreCompact`, `PostCompact`,
`PreModelRequest`, `PostModelRequest`, `Interrupt`. Shape is the same event -> matcher
group -> handlers nesting as Claude Code. Non-managed hooks must be reviewed and trusted
in `/hooks` before they run, which is why it is planned rather than shipped in v0.1.
The older `notify` program key in config.toml is separate and only covers turn completion.

## Gemini CLI (planned, not implemented in v0.1)

`~/.gemini/settings.json` has a `hooks` object: `SessionStart`, `SessionEnd`,
`BeforeAgent`, `AfterAgent`, `BeforeTool`, `AfterTool`, `Notification`, etc. Shape is
event -> matcher groups -> `{name, type:"command", command, timeout}`. Exit code 2 blocks,
JSON on stdout can return `{"decision":"deny"}`. Not installed on the dev machine, so not
verified against fixtures.

## pi (planned, not implemented in v0.1)

pi has no JSON hooks file; extensions are TypeScript packages installed via
`pi install <source>` and listed with `pi list`. No verified event API to target in v0.1.

## dsh (planned, not implemented in v0.1)

Not installed; no hook surface documented in the sources checked for this brief.
