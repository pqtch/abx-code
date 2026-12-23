---
audience: human
---
# abx-code

**Persistent collaborators for Claude Code.** abx gives Claude Code a *facet*: a named collaborator with a sentence on who it is and a long-term goal. It remembers what you decide in each project and comes with you to the next one. Everything stays local, in plain files, and nothing here calls a model.

> **A small public snapshot.** This is the core of a larger system that is still in development. It has facets, project memory, corrections, threads and recall, plus the tool engine and standards it grew out of. Tests run in CI, and a host test installs the plugin into a real Claude Code. Live use has been checked only by hand, so expect rough edges.

Sections: [What is a facet](#what-is-a-facet) · [Try it](#try-it) · [Install](#install) · [What is in this repo](#what-is-in-this-repo) · [Tests](#tests) · [License](#license)

## What is a facet

Claude Code starts each conversation close to blank. Whatever you decided yesterday, or corrected last week, you have to supply again. A facet keeps up with you:

- **It remembers each project.** Decisions and open threads carry into the next conversation in that folder. A correction replaces the old decision, so the next conversation works from the current plan.
- **It comes with you.** Bring the same facet to another folder and it arrives with its identity and the preferences you approved. The first project's decisions stay where they were made.
- **It learns only with your agreement.** With recording on, a local review suggests preferences that keep coming up. A learned preference isn't used until you approve it. Notes and checkpoints the facet writes for open work are saved without asking.
- **It keeps things apart.** Two facets in one folder don't see each other's notes. A subagent is given only the threads you explicitly share. This covers what abx adds to a conversation; it doesn't stop an agent with file access from reading the files.

## Try it

```sh
git clone https://github.com/pqtch/abx-code
cd abx-code
plugin/bin/abx demo
```

It needs Python 3.10 or newer, and no model or account. It uses temporary files only. The demo follows a facet named Ada through a change of plans in a garden, then into a music project, and then adds a second facet beside her.

## Install

You need Claude Code and Python 3.10+ on Linux, macOS or WSL. Open Claude Code in the folder you want to work in, and give the marketplace the absolute path to your checkout:

```text
/plugin marketplace add /absolute/path/to/abx-code
/plugin install abx@abx-code --scope local
/abx:install
```

`/abx:install` helps you name your facet. It also asks whether to record conversations; recording is off unless you choose it. Then start a fresh conversation. [The quickstart](plugin/QUICKSTART.md) shows the messages that save, correct and share things, and where your data lives.

## What is in this repo

| Path | What it is |
|---|---|
| [plugin/](plugin/) | the facet plugin: hooks, skills, and the `abx` launcher ([quickstart](plugin/QUICKSTART.md)) |
| [engine/](engine/README.md) | an MCP server whose `run(code)` runs JavaScript in a Deno sandbox with no permissions, with guards on every call |
| [tools/](tools/) | the engine's tools (`cat`, `ls`, `edit`, `write`, `sh`) and a guard that catches common broad deletes and forced pushes. They run with your permissions; [what that means](engine/README.md) |
| [.abx/standards/](.abx/standards/) | one shape per kind of file, shown by a hook when it applies, each with a check that blocks a bad write |
| [.abx/mods/prompt/](.abx/mods/prompt/README.md) | a Claude Code plugin that applies a workspace's own prompt sections and cuts |
| [docs/DESIGN.md](docs/DESIGN.md) | the design this grew from, including parts not in this snapshot |

The facet plugin stands on its own. The engine, the standards and the prompt mod are what this repository uses for its own work. `.mcp.json` and `.claude/settings.json` load them when you run `claude` in the repository root. The plugin doesn't install them into your projects.

Facet data lives under `$ABX_HOME`, or `~/.local/share/abx` by default, outside your projects.

## Tests

From the root: `python3 -m unittest discover -s tests`, and `python3 tests/host.py` with Claude Code installed. The host test installs the marketplace into a temporary home and drives four sessions with a scripted model. From `engine/`: `deno task test` and `deno task test:tools`. CI runs the unit tests on Linux and macOS, the engine suites, the demo and every standard's check; the host test runs by hand.

## License
MIT, see [LICENSE](LICENSE).
