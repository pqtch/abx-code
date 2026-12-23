---
description: the index standard, shown the first time a session writes a CLAUDE.md or INDEX.md; checked on every write
---
# index — the standard
> A hook puts this folder in front of the model at the moment it applies (`.abx/hooks/standards.json`); it is not a skill and never sits in the skill list.

**When:** before writing or editing any `CLAUDE.md` or `INDEX.md`. An agent walks the workspace by opening one index
after another; when each has the same parts in the same places, it knows where to look before it reads.

- **Rules:** [rule.md](rule.md), shown with this file.
- **Molds:** [templates/INDEX.tmp.md](templates/INDEX.tmp.md), [templates/CLAUDE.tmp.md](templates/CLAUDE.tmp.md).
- **Check:** [scripts/check](scripts/check), run by the hook on every write and by hand over the repo.
