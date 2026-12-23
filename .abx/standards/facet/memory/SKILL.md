---
description: the memory standard, shown the first time a session writes into a facet's memory/ folder
---
# memory — the standard
> A hook puts this folder in front of the model at the moment it applies (`.abx/hooks/standards.json`); it is not a skill and never sits in the skill list.

**When:** before writing or editing any file in `.abx/facets/<facet>/memory/`.

- **Rules:** [rule.md](rule.md), and the checked parts as data in [spec.json](spec.json); both are shown with this file.
- **Mold for the index:** [MEMORY.tmp.md](MEMORY.tmp.md).
- **Check:** [scripts/check](scripts/check). The hook runs it on every write into a lane and refuses one that breaks
  the standard; `scripts/check` with no arguments checks every lane.

What the check refuses: a filename that is not `<type>_<kebab-slug>.md`; frontmatter that is missing, nested
(`metadata:`), or lacks `name`, `description` or a `type` from the closed four; a type that differs from the
filename's prefix; an empty body; a `MEMORY.md` line that is not `file.md: trigger`, names a missing file, or
repeats one; and a memory file with no row.
