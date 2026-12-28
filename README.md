# add-hook

Part of the [Atheerium](https://atheerium.com) toolkit.

Install a hook (notify, guard, format, log) into every coding agent on your machine: one command, the same behaviour everywhere.

```sh
npx add-hook guard
```

## Recipes

| Recipe | What it does | Events |
| --- | --- | --- |
| `notify` | Desktop notification when the agent finishes or needs input (`notify-send`, `osascript`, PowerShell toast; skips quietly if the tool is missing). | `session.stop`, `notification` |
| `guard` | Blocks dangerous tool calls: recursive `rm` of `/`, `git push --force`, and writes to `.env`. Exits 2 with a reason on stderr. | `tool.before` |
| `format` | Formats the file the agent just edited with `prettier` or `dprint` if available locally or on PATH. | `tool.after` |
| `log` | Appends tool-call payloads to a jsonl log (`--file path`, default `~/.add-hook/log.jsonl`). Opt-in payload logging. | `tool.before`, `tool.after` |
| `custom` | Runs your own command on one canonical event: `add-hook custom --event tool.before --command "my-check.sh"`. | any canonical event |

Canonical events: `session.start`, `prompt.submit`, `tool.before`, `tool.after`, `session.stop`, `notification`.

## Commands

```sh
add-hook list                       # recipes + which agents are installed
add-hook notify                     # desktop notification when the agent finishes / needs input
add-hook guard                      # block dangerous tool calls
add-hook format                     # format the file the agent just edited
add-hook log [--file path]          # append tool calls to a jsonl log
add-hook custom --event tool.before --command "my-check.sh"
add-hook status                     # what is installed, per agent
add-hook remove <name>              # remove a recipe from every agent

# global flags: --dry-run, --home <dir>, --agent <id,id>, --json
```

`--home <dir>` makes all reads and writes stay under `<dir>` (useful for testing and fixtures).
`--dry-run` prints the diff and writes nothing.

## Agent support matrix

| Agent | Adapter | Hook surface | Status |
| --- | --- | --- | --- |
| Claude Code | `claude` | `~/.claude/settings.json` (`PreToolUse`, `PostToolUse`, `Stop`, `Notification`, ...) | **verified** against fixtures |
| OpenCode | `opencode` | generated V2 plugin at `~/.config/opencode/plugins/add-hook.ts` (`ctx.tool.hook`, `ctx.session.hook`, `ctx.event.subscribe`) | **verified** against fixtures |
| Codex | `codex` | `~/.codex/hooks.json` (requires `/hooks` trust review) | planned |
| Gemini CLI | `gemini` | `~/.gemini/settings.json` hooks | planned |
| pi | `pi` | extension API (`pi install`) | planned |
| dsh | `dsh` | no documented hook surface | planned |

Research notes and exact payload shapes are in [`docs/HOOKS.md`](docs/HOOKS.md). Guard payload fixtures for each agent are in [`test/fixtures/payloads`](test/fixtures/payloads), with the untested ones marked in its README.

## Safety

**`guard` is a seatbelt, not a sandbox.** It is a pattern matcher on tool payloads; a determined agent can obfuscate a command or use a tool path it does not cover. Do not rely on it as your only protection against destructive actions.

- Everything is written inside `--home` (or your real home by default): installed recipe scripts live under `~/.add-hook/recipes/<name>/`.
- Before modifying an existing config file, add-hook keeps a backup at `<file>.add-hook.bak` and removes it once the file is restored.
- Installs and removals are idempotent; removing a recipe restores the agent config it touched.
- No network, no telemetry, no secrets. Tool payloads are only written by the opt-in `log` recipe.
- Real agent configs are only edited when you run a command without `--home`; the test suite always uses temporary or copied fixture homes.

## Development

```sh
npm install
npm run typecheck && npm test && npm run build
```

Node >= 20, TypeScript, ESM. Dependencies: `mri`, `picocolors`, `smol-toml`.

## What is unverified in v0.1

- OpenCode's V2 plugin API does not document an explicit block API for `tool.execute.before`; the generated plugin throws on a non-zero guard exit. That is tested at the plugin/payload level but not inside a live OpenCode session.
- Claude Code hooks are verified against the documented settings shape and payload fixtures, not against a live Claude Code run on this machine.
- Codex and Gemini CLI payloads are written from their current docs and tested against `guard`, but their adapters are planned, so they were not exercised inside a live agent.
- The notify recipe's macOS (`osascript`) and Windows (PowerShell toast) paths are implemented from docs but only the Linux path is exercised in tests.
