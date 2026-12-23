# index — rules

- **`INDEX.md` is the navigation file:** what is here and where to go. **`CLAUDE.md`** holds only the few lines Claude
  Code should show whenever a folder is touched ("before you work here"), with a routing table only when there is no
  `INDEX.md`.
- A row points and never answers.
- An empty file passes (a placeholder); a file that cannot take the shape says why in one line,
  `<!-- index-standard: skip — <why> -->`.

| Part | What it is | Checked |
|---|---|---|
| frontmatter | optional; a `description:` counts as saying what the folder is | |
| `# <name> — <what it is>` | the title, the first line of the body | yes |
| what the folder is | said once at the top: after the dash, in `description:`, or the first prose line | yes |
| `## Routing` | the first `##` section, only once; an `INDEX.md` must have it | yes |
| `\| Path \| What it is \|` | the routing table under `## Routing`; one row per thing to open | yes |
