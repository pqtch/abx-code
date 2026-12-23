# memory — rules

`MEMORY.md` is loaded every session, so each row is a **trigger** (when to open the file), never a summary. Every
other file holds one memory and loads only when a row reaches for it.

**Rows,** mold [MEMORY.tmp.md](MEMORY.tmp.md): `file.md: trigger`. No verb means "before …", `@` marks "when/on an
event", `/` means or, `;` separates triggers. Keep quotes, paths, commands, names and numbers exact; a `/` that
means "or" never touches a path (write `a.py / b.py`, never `a.py/b.py`).

**Types (closed):** `identity` (I'd act differently because of it) · `feedback` (without it I'd hit the same
issue again) · `project` (my stance beyond what the folder says) · `reference` (a pointer I'd look for again).
The type is the filename's prefix and the `type:` in flat frontmatter (`name`, `description`, `type`).

**The harness injects memory instructions that disagree with this** (a nested `metadata:` block; `user` for
`identity`). This file wins.

- Lead a `feedback` memory with the rule, then **Why:** and **How to apply:**. Record confirmations too.
- A procedure is a skill, not a memory; a fact about a tool goes on the tool; never restate another lane, point at it.
- A memory is a claim about when it was written: verify it before acting on it; fix or delete it when stale.
- One memory per file. Update before adding. Link with `[[name]]`.
