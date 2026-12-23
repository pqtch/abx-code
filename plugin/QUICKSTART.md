---
audience: human
---
# Bring a facet with you

A facet keeps its name, long-term goal and preferences you choose to share. Each folder has its own decisions, threads and optional conversation history. Several facets can join the same folder.

## Try the example

From the checkout on Linux, WSL or macOS with Python 3.10 or newer, run `plugin/bin/abx demo`. It follows Ada through a change of plans in a garden and into a music project. The approval is simulated. All example data disappears when it ends.

## Meet your facet in Claude Code

Open Claude Code in a folder you trust. Use the absolute path to the checkout containing this plugin.

```text
/plugin marketplace add /absolute/path/to/abx-code
/plugin install abx@abx-code --scope local
/abx:install
```

The interview helps choose a name and goal. Use a fresh conversation after setup. In a second folder, repeat the setup with the same name to bring your facet along. Use `/abx:facets` to switch collaborators. Each conversation keeps its original facet.

Talk normally. When something must stick immediately, send one of these as a message on its own.

```text
remember orchard: Order trees in March.
correct orchard: Wait until after the April frost check.
thread garden: Choose two varieties for the shady corner.
share thread drawing: Sketch the blossom in charcoal.
close thread garden
```

In another conversation, mention the orchard. Try asking what you originally decided if recording was enabled. Current recall returns the correction. Searching history can also find old wording. A shared thread goes to every subagent of this facet here until closed. A plain thread stays with the facet. The hook controls added context. A delegate may still see its assignment or have access to local files.

## What changes over time

Recording is optional. When enabled, ABX stores prompts and final replies locally. On the first launch each day it looks for distinctive words that repeatedly appear alongside a topic in different sessions. Those words become extra search terms. Repeated preference statements can become review suggestions. A facet can also suggest an exact short user message. Use `/abx:review` to decide what to keep here, what to carry to other projects and what to discard. A project decision takes precedence over a personal preference with the same topic.

The same integration can run on a schedule with `plugin/bin/abx dream --all`. ABX installs no background service. The pass is local and deterministic. It never rewrites a facet's identity, executes old messages or changes permissions.

## Your data

Use the launcher from the folder you registered. `abx` below means the absolute path to `plugin/bin/abx`.

- `abx doctor` shows the active facet, recording state and data locations. `abx boot` and `abx delegate` preview the context each hook adds.
- `abx record off` stops new conversation recording. Decisions, open threads, checkpoints, prior reviews and previous records remain. The host maintains its own history independently.
- `abx history` shows decision revisions. `abx undo ID` reverses the most recent revision for that topic. Earlier versions stay in history.
- `abx leave` detaches the current facet here. Repeat for other facets as needed. Uninstall with `/plugin uninstall abx@abx-code --scope local`.
- Data lives under `$ABX_HOME` or `$XDG_DATA_HOME/abx` (default `~/.local/share/abx`). Deleting a project's data folder removes that project's local history. Deleting a facet profile affects every project using it. Folder registrations are keyed by absolute path. Detach before moving a folder or reusing its path.
- Records are ordinary local files. Secret filtering is partial. Context and tool results added to conversations reach your configured model. Keep recording off around sensitive material. This is a personal workspace, with no isolation against other programs or users that can read these files.

## Verify a checkout

Run `python3 -m unittest discover -s tests`, `python3 tests/bench.py`, `claude plugin test plugin` and `python3 tests/host.py` from the repository root. The host test uses a temporary home, a local marketplace install and a loopback Messages fixture. It checks the actual request and tool result. It cannot determine what a live model will choose to recall.

The benchmark measures only ABX opening text and retrieved rows. It uses UTF-8 bytes by default or cl100k proxy tokens with tiktoken available. It probes synthetic place-and-topic pairs with explicit cues. Host prompts, tool definitions, replies, and actual billing are outside the measurement.
