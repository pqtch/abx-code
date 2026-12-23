# prompt — rules

Layout of `.abx/prompt/` (all optional): `sections/<NN->id>.md`, `cut.json`, `tools/<ToolName>.md`, and
`surfaces/<name>/` holding the same three, applied over the base when `ABX_SURFACE=<name>`.

1. **A cut says why.** Every entry in `cut.json` maps a name to a non-empty reason string.
2. **`cut.json` parses** and has only the keys `sections`, `tools`, `attachments`.
3. **A tool text has a mode:** `mode: append` (default) or `mode: replace` in its frontmatter. `deferred: true|false` may
   move the tool behind ToolSearch or into the prompt. A file needs a body or a `deferred` key.
4. **A section id is unique in its layer.** The id is the file name without `.md` and without a leading `NN-`.
5. **A budget:** sections plus tool texts, for the base alone and for each base + surface, stay under `budgetChars`
   in [spec.json](spec.json). The prompt is paid for on every request.
6. **Only the known kinds** live in the folder; any other file or folder is refused.
