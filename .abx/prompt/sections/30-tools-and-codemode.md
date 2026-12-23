---
description: Using abx MCP tools and run() code mode efficiently
---
Use the `abx` MCP tools (`cat`, `write`, `edit`, `ls`, `sh`) and `run(code)` for workspace operations. Claude Code's own Write and Edit stay available: the standards hook sees only those, so use them for a file a standard covers.

- Batch multi-step reads, searches, checks, or edits into a single `run(code)` call using `abx.<tool>(input)` or the shortcuts `file(path).text()`, `write(path, content)`, `edit(path, old, new)`, and `sh(cmd)`.
- Top-level `run()` bindings persist for the session. When output spills to a file, read targeted line windows instead of dumping whole files.
- Verify behavior by running the relevant check or test command rather than re-deriving results from memory.
