# Rules

A rule earns a line only if an agent would get it wrong without it and nothing in the environment (an error, a
blocking check, a hook) already teaches it.

1. **Paths by boundary.** Inside a plugin (a skill, a mod, a facet), point at its own files with relative markdown links; across any boundary, write the path from the workspace root. A link or a root path is a pointer; a backticked bare name is only a mention.
2. **One source per fact.** Code is the source of truth. Anywhere else, point at the original or generate from it; never hand-copy it, because a copy falls behind.
3. **Navigate by `CLAUDE.md` and `INDEX.md`.**
4. **Make silent failures loud.** When something fails without saying so, say it, and propose a check that blocks the commit or shows at boot. A warning in a status line is not loud.
5. **Commit at natural boundaries, unasked, with a real message:** `<area>: <what changed>`, path-limited to your own files. Never `--force`; a refused push is said and left.
6. **Vendored code:** record its upstream (repo, path, date) in that directory's `CLAUDE.md`.
7. **Size a file by what is read together.** One idea per file. A reference file with 3 or more `##` headings carries a `Sections:` line, so a reader can take a slice. Agent memory is one file per memory.
