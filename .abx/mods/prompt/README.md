# prompt — a workspace's own system-prompt changes, as data

One generic mod applies `<root>/.abx/prompt/` (root = `CLAUDE_PROJECT_DIR`, else the session root). Without that folder
it passes everything through and writes nothing. The folder is read once per load and cached, so every request
carries the same text and the prompt cache holds. Load it with `claude --plugin-dir .abx/mods/prompt`.

## Layout (all optional)
- `sections/<NN->id.md`: added to the system prompt as the session-scoped section `prompt:<id>`, after the native ones, in file-name order. A leading `NN-` sets the order and is not part of the id. Frontmatter is stripped.
- `cut.json`: `{"sections": {"<native id>": "<reason>"}, "tools": {...}, "attachments": {...}}`. Sections are dropped from `prompt.compose`'s list (the one list that names every id, so an id that matches nothing can be seen; `prompt.section` cannot report a rename). Tools leave the pool at `tool.list`. An attachment type answers `{text: null}`.
- `tools/<ToolName>.md`: frontmatter `mode: append` (default) or `replace`; the body is added after a blank line, or replaces the description (`tool.describe`; a text already present is not added twice). `deferred: true|false` sets `isDeferred`; the body may then be empty.
- `surfaces/<name>/`: the same three, layered over the base when `ABX_SURFACE=<name>`. A surface section with a base id replaces it in place; new ones come after the base ones; cuts merge; its tool texts apply after the base's.

A malformed `cut.json`, a bad mode or an unreadable file passes everything through unchanged and records `error`.

## State
At `prompt.compose` (and `tool.list`) the mod writes `<root>/.abx/state/prompt/<session id>.json`, only when its content changes:
`surface`, `added` (id, chars), `cut` (sections, tools, attachments), `tools` (tool, mode, chars, deferred), `deferred`, `unmatched` (cut section or tool ids that the engine does not have: renamed or dropped), `nativeSections`, `error`.
`.abx/standards/prompt/scripts/check --state` reads these and refuses an unmatched cut.

## Tests
- `claude plugin test .abx/mods/prompt`: unit tests of the loader (`hooks/folder.ts`).
- `.abx/mods/prompt/canary.sh`: live, against the real model (two short haiku calls and one sonnet call): a scratch folder with a section, a Bash text, a cut of WebSearch and `memory`, and Monitor pulled out of deferral; with the mod the model must see them, without it (control) it must not. A third call, in Code Mode, must see a REPL text and no WebSearch in REPL's generated interface. Exit 0 pass.
