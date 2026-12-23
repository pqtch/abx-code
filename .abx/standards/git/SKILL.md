---
description: the git standard, shown the first time a session runs git commit; a commit that breaks it is refused
---
# git — the standard
> A hook puts this folder in front of the model at the moment it applies (`.abx/hooks/standards.json`); it is not a skill and never sits in the skill list.

**When:** before `git commit`.

- **Rules:** [rule.md](rule.md), and the subject's shape as data in [spec.json](spec.json); both are shown with this file.
- **Check:** [scripts/check](scripts/check). On `git commit` the hook judges the `-m` subject with it, and runs every
  other standard's check on the staged files; either refuses the commit.
