# Guard payload fixtures

Fixtures are written from the current docs in `docs/HOOKS.md`.

| File | Source | Status |
| --- | --- | --- |
| `claude-*.json` | Claude Code hooks reference | tested against guard |
| `opencode-v2-tool-before-rm.json` | OpenCode V2 tool hook event shape (`event.tool`, `event.input`) | tested against guard |
| `opencode-normalized-tool-before-rm.json` | Payload the generated OpenCode plugin sends to recipes | tested against guard |
| `codex-*.json` | Codex hooks reference (`tool_name`, `tool_input`) | tested against guard, untested inside live Codex (adapter is planned) |
| `gemini-*.json` | Gemini CLI hooks reference (`tool_name`, `tool_input`) | tested against guard, untested inside live Gemini CLI (adapter is planned) |

pi and dsh have no hook payload fixture: no verified hook surface for v0.1.
