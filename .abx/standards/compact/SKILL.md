---
description: the compaction standard; its rule.md is added to Claude Code's compaction instructions, and is never loaded otherwise
---
# compact — the standard
> A hook puts this folder in front of the model at the moment it applies (`.abx/hooks/standards.json`); it is not a skill and never sits in the skill list.

**When:** just before a compaction (PreCompact). Only [rule.md](rule.md) is injected, so the summary's instructions
carry nothing else.
