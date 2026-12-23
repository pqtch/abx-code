---
description: the prompt standard, shown the first time a session writes under .abx/prompt/; checked on every write
---
# prompt — the standard
> A hook puts this folder in front of the model at the moment it applies (`.abx/hooks/standards.json`); it is not a skill and never sits in the skill list.

**When:** before writing or editing anything under `.abx/prompt/`, the one folder a workspace uses to change Claude
Code's system prompt, tool descriptions and injected messages. The prompt mod (`.abx/mods/prompt`) applies it.

- **Rules:** [rule.md](rule.md), shown with this file. The budget is in [spec.json](spec.json).
- **Molds:** [templates/SECTION.tmp.md](templates/SECTION.tmp.md) (a section), [templates/TOOL.tmp.md](templates/TOOL.tmp.md) (a tool text), [templates/cut.tmp.json](templates/cut.tmp.json).
- **Check:** [scripts/check](scripts/check), run by the hook on every write and by hand over the folder; `check --state` also reads the mod's state files and refuses a cut id that matched nothing (Claude Code renamed or dropped it). Its test is [scripts/test](scripts/test).
