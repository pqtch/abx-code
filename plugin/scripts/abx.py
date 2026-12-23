#!/usr/bin/env python3
"""ABX command line and Claude Code hook adapter."""

import argparse
import json
import os
import sys
from pathlib import Path

from events import hook
from memory import (
    boot,
    delegate,
    dream,
    line,
    pending,
    propose,
    retrieve,
    review,
    search_sessions,
    thread,
    topic,
)
from store import (
    Lane,
    binding,
    get_config,
    home,
    locked,
    now,
    read,
    register,
    session_lane,
    write,
)


def checkpoint(lane, text, source):
    lane.data["brief"] = {"text": line(text, 360), "at": now(), "source": source}
    lane.save()


def tool(lane, action, args):
    if action == "recall":
        return (
            retrieve(lane, args["query"]) or "No matching current memories or threads."
        )
    if action == "sessions":
        if not lane.recording:
            return "Recording is off here."
        return search_sessions(lane, args["query"]) or "No matching exchanges."
    if action == "suggest":
        return propose(lane, args["session_id"], args["quote"])
    if action == "note":
        key = topic(args["topic"])
        if lane.data["threads"].get(key, {}).get("shared"):
            raise ValueError(
                "Only an explicit share thread command can update shared context."
            )
        thread(lane, key, args["text"])
        return f"Saved open thread [{key}]."
    if action == "checkpoint":
        checkpoint(lane, args["text"], "facet")
        return "Checkpoint saved."
    raise ValueError("Unknown tool.")


def parser():
    p = argparse.ArgumentParser(description="Bring a personal facet to this folder.")
    p.add_argument("--root", type=Path, default=Path.cwd())
    p.add_argument("--facet", default=os.getenv("ABX_FACET"))
    sub = p.add_subparsers(dest="action", required=True)
    a = sub.add_parser("join", help="Create or bring a facet to this folder")
    a.add_argument("name", nargs="?", default="ada")
    a.add_argument("--self", dest="identity")
    a.add_argument("--goal")
    a.add_argument("--record", action="store_true")
    sub.add_parser("use").add_argument("name")
    sub.add_parser("record").add_argument("value", choices=["on", "off"])
    sub.add_parser("dream").add_argument("--all", action="store_true")
    for k in ("doctor", "boot", "review", "delegate", "leave", "hook", "history"):
        sub.add_parser(k)
    sub.add_parser("tool").add_argument("payload")
    for k in ("recall", "sessions", "checkpoint", "close", "undo"):
        sub.add_parser(k).add_argument("value")
    for k in ("remember", "personal", "thread", "share"):
        a = sub.add_parser(k)
        a.add_argument("key")
        a.add_argument("text")
    a = sub.add_parser("file")
    a.add_argument("id")
    a.add_argument("decision", choices=("project", "personal", "drop"))
    a.add_argument("key", nargs="?")
    return p


def execute(a):
    root = a.root.resolve(strict=True)
    action = a.action
    if action == "hook":
        event = json.load(sys.stdin)
        hook(Path(os.getenv("CLAUDE_PROJECT_DIR") or event.get("cwd") or root), event)
        return
    if action == "join":
        print("Profile", register(root, a.name, a.identity, a.goal, a.record))
        print("Joined", a.name, "in", root)
        return
    if action == "tool" and not get_config(root):
        print("inactive")
        return
    if action == "dream" and a.all:
        count = 0
        for path in (home() / "projects").glob("*/members.json"):
            config = read(path)
            for member, settings in config["members"].items():
                if settings["record"] and Path(config["root"]).is_dir():
                    dream(Lane(Path(config["root"]), member), force=True)
                    count += 1
        print("Integrated", count, "registered projects/facets.")
        return
    if action == "tool":
        obj = json.loads(a.payload)
        lane = session_lane(root, obj.get("session_id"), a.facet)
    else:
        lane = Lane(root, a.name if action == "use" else a.facet)
    if action == "tool":
        if obj["action"] == "enabled":
            print("active")
        else:
            print(tool(lane, obj["action"], obj))
    elif action == "use":
        lane.config["default"] = lane.facet
        write(binding(root), lane.config)
        print("Default for new sessions", lane.facet)
    elif action == "leave":
        del lane.config["members"][lane.facet]
        if lane.config["members"]:
            if lane.facet == lane.config["default"]:
                lane.config["default"] = next(iter(lane.config["members"]))
            write(binding(root), lane.config)
        else:
            binding(root).unlink()
        print("Detached. Kept local history in", lane.folder)
    elif action == "record":
        lane.config["members"][lane.facet]["record"] = a.value == "on"
        write(binding(root), lane.config)
        print("Recording", a.value)
    elif action == "doctor":
        print(
            json.dumps(
                dict(
                    facet=lane.facet,
                    members=list(lane.config["members"]),
                    data=str(lane.folder),
                    profile=str(lane.profile),
                    recording=lane.recording,
                    boot_bytes=len(boot(lane).encode()),
                    memories=len(lane.memories()),
                    personal=len(lane.memories(True)),
                    pending=len(pending(lane)),
                    last_dream=lane.data.get("night"),
                ),
                indent=2,
            )
        )
    elif action == "boot":
        print(boot(lane))
    elif action == "delegate":
        print(delegate(lane))
    elif action == "dream":
        if not lane.recording:
            raise ValueError("Enable recording before integrating sessions.")
        dream(lane, force=True)
        print(len(lane.data["links"]), "topics linked,", len(pending(lane)), "pending")
    elif action == "review":
        for pid, suggestion in pending(lane).items():
            print(
                pid, suggestion["text"], "· sessions", ", ".join(suggestion["sources"])
            )
        if not pending(lane):
            print("Nothing awaiting review.")
    elif action == "file":
        review(lane, a.id, a.decision, a.key)
        print("Filed", a.id, a.decision)
    elif action in {"remember", "personal"}:
        print(
            lane.remember(
                topic(a.key), line(a.text), "user", personal=action == "personal"
            )
        )
    elif action == "history":
        for store in [lane.data, lane.personal]:
            for row in store["history"]:
                print(row["id"], row["at"], row["key"], row["text"], row["source"])
    elif action == "undo":
        for personal in (False, True):
            events = (lane.personal if personal else lane.data)["history"]
            row = next((r for r in events if r["id"] == a.value), None)
            if row:
                if lane.active(personal)[row["key"]]["id"] != row["id"]:
                    raise ValueError(
                        "A newer revision exists. Undo the latest one first."
                    )
                prev = next((r for r in events if r["id"] == row["replaces"]), {})
                print(
                    lane.remember(
                        row["key"],
                        prev.get("text", ""),
                        "undo:" + a.value,
                        personal,
                        prev.get("pin", False),
                    )
                )
                return
        raise ValueError("Unknown revision.")
    elif action in {"thread", "share"}:
        thread(lane, a.key, a.text, action == "share")
        print("Saved", a.key)
    elif action == "close":
        if lane.data["threads"].pop(topic(a.value), None) is None:
            raise ValueError("No matching open thread.")
        lane.save()
    elif action == "checkpoint":
        checkpoint(lane, a.value, "user")
    elif action in {"sessions", "recall"}:
        print(tool(lane, action, {"query": a.value}))


if __name__ == "__main__":
    os.umask(0o077)
    args = parser().parse_args()
    if args.action == "hook" and os.getenv("ABX_DISABLE") == "1":
        sys.exit(0)
    try:
        with locked():
            execute(args)
    except (OSError, KeyError, ValueError, TypeError) as exc:
        sys.exit(f"abx: {exc}")
