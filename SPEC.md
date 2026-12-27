# add-hook — spec

**Mission.** `npx add-hook <recipe>` installs a hook (notify, guard, format, log) into
every coding agent on the machine — one command, the same behaviour everywhere.

- npm name: `add-hook` (free, checked 2026-12-27)
- Idea rank: **6 of 10** in the npm lane (index: `~/dev/personal/NPM-LANE.md`)
- Repo: local-only, single package, Node >= 20, TypeScript, ESM

## Why this exists

Hooks are the one part of agent config that every harness does differently — Claude
Code uses JSON hook matchers in settings, OpenCode uses its plugin event API, Codex
has a `notify` program, others have nothing. Evidence that bridging hook ecosystems
travels: `@deepseek-ai/dsh-hooks-claude-code` does **1.15M downloads/month** (it lets
DeepSeek's harness run Claude Code hooks); `cc-hooks-ts` 28k; `@bendrucker/claude-hooks`
11k. The "one command, all agents" pattern is the biggest traffic lane on npm
(`add-mcp` 2.52M/mo, `rulesync` 1.70M/mo — measured 2026-12-27).

Thinner evidence than ideas 1–5: treat it as a bet, not a certainty.

## Step 0 — research first (45 min)

For each agent, find out how hooks actually work in the installed/current version:
Claude Code (`~/.claude/settings.json` hooks: events, matcher, command shape), OpenCode
(plugin API: which events, how a plugin file is registered, `~/.config/opencode/plugin/`),
Codex (`notify` in `~/.codex/config.toml`), and whether pi/dsh/gemini-cli have any hook
surface. Write findings plus exact JSON/TS snippets to `docs/HOOKS.md`.
Implement only adapters you can verify; do not invent events.

## v0.1 — build exactly this

Canonical event names: `session.start`, `prompt.submit`, `tool.before`,
`tool.after`, `session.stop`, `notification`.

    npx add-hook list                       # recipes + which agents are installed
    npx add-hook notify                     # desktop notification when the agent finishes / needs input
    npx add-hook guard                      # block dangerous tool calls (rm -rf /, force push, .env writes)
    npx add-hook format                     # format the file the agent just edited (prettier/dprint if present)
    npx add-hook log [--file path]          # append tool calls to a jsonl log
    npx add-hook custom --event tool.before --command "my-check.sh"
    npx add-hook status                     # what is installed, per agent
    npx add-hook remove <name>              # remove a recipe from every agent
    # global: --dry-run, --home <dir>, --agent <id,id>, --json

- Recipe = a folder `src/recipes/<name>/` with a `recipe.json` (events -> commands)
  and any scripts it needs.
- `notify`: libnotify (`notify-send`) on Linux, `osascript` on macOS, PowerShell toast
  on Windows; skip quietly if the tool is missing.
- `guard`: a small script that reads the tool-call JSON on stdin and exits non-zero
  with a reason when a pattern matches; must be tested with fixtures of each agent's
  stdin payload (write them from the docs; mark which are untested).
- Adapter contract: `{id, detect(home), install(home, hookSpec), remove(home, name), list(home)}`.
  Follow the same writer rules as `add-provider`: `ctx.home` only, backup before
  writing, state file, idempotent, `--dry-run` diff.

### Tests (`node --test`)

- Fixture homes per agent: install → compare; install twice = one; remove restores.
- `guard` unit tests: allow `ls`, block `rm -rf /`, block `git push --force`.
- No test touches the real `$HOME`.

## Out of scope for v0.1

No hook marketplace, no web UI, no network, no daemon, no wizard beyond simple prompts.

## Rules (non-negotiable)

- Local only: no push, no npm publish, no repo creation, no posts.
- **Never act on the real `$HOME`** in development — fixtures only, `--home` supported.
- No secrets; no telemetry; never log tool payloads beyond the opt-in `log` recipe.
- Dependencies: one arg parser, `picocolors`, `smol-toml`. Nothing else.
- Gate: `npm run typecheck && npm test && npm run build` before each commit.
- Git: local `main`, Conventional Commits. Stay inside this directory.

## Definition of done (v0.1)

- Two verified adapters (Claude Code + OpenCode) work against fixtures; the other
  agents are listed as planned in the README matrix.
- README: one-liner, the recipe list, the agent matrix, the safety note ("guard is a
  seatbelt, not a sandbox").
- Everything committed, Status filled.

## How this wins

Same playbook as add-provider: one command, visible support matrix, posts in the
agent Discords, and one genuinely useful killer recipe (`guard`) that is easy to demo.
If `add-provider` lands an audience first, cross-link the two from their READMEs.

## Status (update after each working session)

- v0.1: done (2026-12-27)
  - Adapters: Claude Code (`~/.claude/settings.json`) and OpenCode (generated V2 plugin at `~/.config/opencode/plugins/add-hook.ts`) verified against fixture homes; Codex, Gemini CLI, pi, dsh listed as planned in README matrix.
  - Recipes: `notify`, `guard`, `format`, `log` (with `--file`), `custom`; all support `--dry-run`, `--home`, `--agent`, `--json`, plus `list`, `status`, `remove`.
  - Safety: all writes under ctx.home, backups at `<file>.add-hook.bak`, state file at `<home>/.add-hook/state.json`, idempotent installs, remove restores fixture homes.
  - Research: `docs/HOOKS.md`; guard payload fixtures in `test/fixtures/payloads` with tested/untested notes.
  - Tests: `node --test` 33 passing (fixture homes per agent, idempotency, restore, dry-run, guard allow/block, custom, log/notify/format scripts); gate green (`typecheck`, `test`, `build`).
  - Unverified: live Claude Code and live OpenCode sessions (fixture + generated-plugin level only), OpenCode V2 throw-to-block behavior, Codex/Gemini fixtures inside live agents, macOS/Windows notify paths.
  - Committed locally on `main`; no push, no publish, no repo creation.
