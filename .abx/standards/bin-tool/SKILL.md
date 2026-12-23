---
description: the bin-tool standard, shown the first time a session writes a tool in .abx/bin; checked on every write
---
# bin tool — the standard
> A hook puts this folder in front of the model at the moment it applies (`.abx/hooks/standards.json`); it is not a skill and never sits in the skill list.

**When:** before writing or editing an executable in `.abx/bin/`. A tool's header is the only manual an agent
reads, so the first lines carry what a caller needs.

- **Rules:** [rule.md](rule.md), shown with this file.
- **Mold:** [templates/TOOL.tmp](templates/TOOL.tmp). Copy it to `.abx/bin/<name>`, then `chmod +x`.
- **Check:** [scripts/check](scripts/check), run by the hook on every write and by hand over `.abx/bin`.
