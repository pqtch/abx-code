# hooks — Claude Code hooks that put each standard in front of the model when it applies

## Routing
| Path | What it is |
|---|---|
| `.abx/hooks/standards.py` | the hook: shows a standard the first time its moment comes, then runs its check on every matching write |
| `.abx/hooks/memory.py` | at session start, injects the active facet's `MEMORY.md` (`ABX_FACET`, or `claude --agent <facet>`); test: `test_memory.py` |
| `.abx/hooks/standards.json` | which standard fires on which tool, path or event; edit this to move or add one |
| `.claude/settings.json` | where Claude Code is told to run the hooks (SessionStart, PreToolUse, PreCompact) |
