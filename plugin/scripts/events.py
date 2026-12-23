"""Model-visible hooks. Pending proposals and raw session logs stay out of boot."""

import json
import os
from pathlib import Path

from context import cues
from memory import ACTION, boot, clean, command, delegate, dream, retrieve
from store import session_lane, digest, get_config, now, read, write


def last_prompt(event):
    """Bounded recovery for a missed first submit. Ignore agent messages and tool data."""
    path = Path(event.get("transcript_path", ""))
    if not path.is_file() or path.name != event["session_id"] + ".jsonl":
        return ""
    with path.open("rb") as f:
        f.seek(max(0, path.stat().st_size - 512_000))
        for raw in reversed(f.readlines()):
            try:
                row = json.loads(raw)
            except (ValueError, UnicodeError):
                continue
            if row.get("type") != "user" or row.get("sessionId") != event["session_id"]:
                continue
            content = row.get("message", {}).get("content")
            if (
                isinstance(content, str)
                and row.get("promptId")
                and not row.get("isMeta")
                and not row.get("isSidechain")
                and not row.get("agentId")
                and row.get("promptSource") in {"sdk", "prompt", "user"}
            ):
                return content.strip()
    return ""


def submit(lane, sid, prompt, state):
    if not prompt or prompt.startswith("/"):
        return ""
    if lane.recording:
        path = lane.session(sid)
        session = read(path, {"id": sid, "turns": []})
        session["turns"].append({"at": now(), "user": clean(prompt)})
        write(path, session)
    change = command(lane, prompt, sid)
    if change:
        return change
    matches = retrieve(lane, prompt, limit=3, budget=1100, focused=True)
    seen = state.get("shown", [])
    lines = [s for s in matches.splitlines() if digest(s) not in seen]
    if lines:
        state["shown"] = (seen + [digest(s) for s in lines])[-64:]
        return "Related background (current requests win)\n" + "\n".join(lines)
    return ""


def hooked(lane, event):
    kind = event["hook_event_name"]
    sid = digest(event["session_id"])[:16]
    if kind == "SubagentStart":
        return delegate(lane)
    if event.get("agent_id"):
        return ""
    marker = lane.folder / "active" / (sid + ".json")
    state = read(marker, {})
    if kind == "SessionStart":
        if lane.recording:
            dream(lane)
        text = boot(lane)
        state["resume"] = event.get("source") == "resume"
        state["shown"] = [digest(s) for s in text.splitlines()]
        write(marker, state)
        return text
    if kind == "UserPromptSubmit":
        result = submit(lane, sid, event["prompt"].strip(), state)
        state["submitted"] = True
        write(marker, state)
        return result
    if kind in {"Stop", "SessionEnd"}:
        if not state.get("submitted") and marker.exists() and not state.get("resume"):
            prompt = last_prompt(event)
            if prompt:
                submit(lane, sid, prompt, state)
                state["submitted"] = True
                write(marker, state)
        if kind == "SessionEnd":
            marker.unlink(missing_ok=True)
            return ""
        session = read(lane.session(sid)) if lane.recording else None
        if session and session["turns"] and event.get("last_assistant_message"):
            last = session["turns"][-1]
            last["reply"] = clean(event["last_assistant_message"])
            write(lane.session(sid), session)
            if (
                not ACTION.fullmatch(last["user"])
                and not last["user"].lower().startswith("close thread ")
                and last["at"] > lane.data.get("last", {}).get("at", "")
            ):
                hint = cues(last["user"])
                if hint and "[REDACTED]" not in last["user"]:
                    lane.data["last"] = {"at": last["at"], "sid": sid, "hint": hint}
                    lane.save()
    return ""


def hook(root, event):
    if os.getenv("ABX_DISABLE") == "1" or not get_config(root):
        return
    lane = session_lane(root, event["session_id"], os.getenv("ABX_FACET"))
    text = hooked(lane, event)
    if text:
        print(
            json.dumps(
                {
                    "hookSpecificOutput": {
                        "hookEventName": event["hook_event_name"],
                        "additionalContext": text,
                    }
                }
            )
        )
