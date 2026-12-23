# Workspace

The workspace: everything in this folder. Every path in these files is written from this folder (the root).

## Routing
| Path | What it is |
|---|---|
| `plugin/` | personal facets for Claude Code, with a local walk-through in `plugin/QUICKSTART.md` |
| `tests/` | facet state tests, retrieval benchmark and isolated Claude Code host test |
| `engine/` | the abx MCP server: tools, guards and `run(code)` code mode in a permissionless sandbox |
| `tools/` | the bundled tools the engine serves (cat, edit, ls, sh, write) and their guards in `_guards/`; tests in `tools/test/` |
| `examples/` | `hello.js`, a code-mode script (`cd engine && deno task demo`), and `prompt/`, a fixture workspace for the prompt mod |
| `.abx/ABX.md` | the engine's rules, loaded below |
| `.abx/rules/` | loaded every session: the numbered rules, navigation, lean |
| `.abx/standards/` | one folder per kind of thing, shown by a hook only when it applies: SKILL.md, rule.md, molds, check |
| `.abx/prompt/` | this workspace's own prompt: sections, cuts and tool texts the prompt mod applies (`--plugin-dir .abx/mods/prompt`) |
| `.abx/mods/prompt/` | the prompt mod: applies a workspace's `.abx/prompt/` folder (README inside); its standard is `.abx/standards/prompt/` |
| `.abx/hooks/` | the hook that shows each standard at its moment, and which fires when |


@.abx/ABX.md
