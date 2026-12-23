#!/usr/bin/env python3
"""memory.py — SessionStart hook: puts the active facet's memory index (MEMORY.md) in front of the model.

The prompt mod cuts Claude Code's native memory (.abx/prompt/cut.json), so this is the only memory a session gets.
Which facet: the session's agent type when a folder .abx/facets/<agent>/ exists (claude --agent <name>), else
ABX_FACET. A claude started from inside a facet session inherits ABX_FACET; unset it there if that is wrong.
Fires on every SessionStart (startup, resume, clear, compact), so the index is back after a compaction.
Prints nothing when no facet folder exists. Says so, loudly, when facets exist but none is chosen, the chosen one
has no MEMORY.md, or the index is too long to inject: Claude Code saves a hook's text to a file once it passes
about 10,000 characters and shows the model only a 2 KB preview of it, so past BUDGET the model is told to read the
file instead. Exit 0 always: a broken hook must not stop a session, so a failure is printed as the context.
Test: python3 .abx/hooks/test_memory.py
"""
import json, os, sys

BUDGET = 9000
ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '../..'))
FACETS = os.path.join(ROOT, '.abx/facets')


def context(payload):
    names = sorted(d for d in os.listdir(FACETS) if os.path.isdir(os.path.join(FACETS, d))) \
        if os.path.isdir(FACETS) else []
    if not names:
        return None
    agent = payload.get('agent_type') or ''
    name = agent if agent in names else os.environ.get('ABX_FACET', '')
    if not name:
        return (f"## Memory: none loaded. No facet was chosen, so this session has no memory "
                f"(facets here: {', '.join(names)}). Start with ABX_FACET=<facet> claude.")
    if name not in names:
        return f"## Memory: none loaded. ABX_FACET={name}, but .abx/facets/{name}/ does not exist (facets here: {', '.join(names)})."
    rel = f'.abx/facets/{name}/memory/MEMORY.md'
    path = os.path.join(ROOT, rel)
    if not os.path.isfile(path):
        return f"## Memory: none loaded. You are {name}, but {rel} does not exist (mold: .abx/standards/facet/memory/MEMORY.tmp.md)."
    text = open(path, errors='replace').read().strip()
    head = (f"## Memory: you are {name}. Your memory index, {rel}: each row names a file beside it and the moment "
            f"to open it. A memory is a claim from when it was written: check it before acting on it.")
    if len(head) + len(text) + 2 > BUDGET:
        return (f"## Memory: you are {name}. Your memory index, {rel}, is {len(text)} characters, too long to inject "
                f"(past ~10,000 Claude Code saves it to a file and shows only the start). Read {rel} now, in full, "
                f"before your first answer; then trim it.")
    return head + '\n\n' + text


def main():
    try:
        raw = sys.stdin.read()
        out = context(json.loads(raw) if raw.strip() else {})
    except Exception as e:
        out = f'## Memory: none loaded. memory.py failed: {type(e).__name__}: {e}'
    if out:
        print(json.dumps({'hookSpecificOutput': {'hookEventName': 'SessionStart', 'additionalContext': out}}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
