"""Personal state lives outside projects. Project registration is explicit and local."""

import fcntl
import hashlib
import json
import os
import re
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


def now():
    return datetime.now(timezone.utc).isoformat()


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()[:24]


def home():
    base = Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local/share")
    return Path(os.getenv("ABX_HOME") or base / "abx").expanduser().resolve()


def name(value):
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,31}", value):
        raise ValueError("Use a short lowercase name, starting with a letter.")
    return value


def read(path, default=None):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    raw = (
        value
        if isinstance(value, str)
        else json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    )
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


@contextmanager
def locked():
    home().mkdir(mode=0o700, parents=True, exist_ok=True)
    with (home() / ".lock").open("a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def project(root):
    return home() / "projects" / digest(str(root.resolve()))


def binding(root):
    return project(root) / "members.json"


def get_config(root):
    config = read(binding(root))
    if config and config["root"] != str(root.resolve()):
        raise ValueError("Workspace registration mismatch.")
    return config


def register(root, facet, identity=None, goal=None, record=False):
    facet = name(facet)
    config = get_config(root) or {
        "root": str(root.resolve()),
        "default": facet,
        "members": {},
    }
    if identity is not None and (not identity.strip() or len(identity.encode()) >= 550):
        raise ValueError("Use 1–549 UTF-8 bytes for the facet self.")
    if goal is not None and len(goal.encode()) >= 550:
        raise ValueError("Use a shorter goal.")
    profile = home() / "facets" / facet
    if not (profile / "self.md").exists():
        write(
            profile / "self.md",
            identity or f"I am {facet}. I help you carry work across sessions.",
        )
    elif identity is not None:
        raise ValueError("This facet already exists. Edit its self.md explicitly.")
    if goal is not None:
        if (profile / "goal.md").exists():
            raise ValueError("Edit the existing goal.md explicitly.")
        write(profile / "goal.md", goal)
    config["members"].setdefault(facet, {"record": record})
    write(binding(root), config)
    return profile


class Lane:
    def __init__(self, root, facet=None):
        self.root = root.resolve()
        self.config = get_config(root)
        if not self.config:
            raise ValueError("No facets here yet. Run /abx:install.")
        self.facet = name(facet or self.config["default"])
        if self.facet not in self.config["members"]:
            raise ValueError("This facet has not joined this project.")
        self.profile = home() / "facets" / self.facet
        self.folder = project(root) / self.facet
        self.data = read(
            self.folder / "work.json",
            {
                "threads": {},
                "history": [],
                "suggestions": {},
                "links": {},
            },
        )
        self.personal = read(self.profile / "values.json", {"history": []})
        self.recording = self.config["members"][self.facet]["record"]

    def save(self):
        write(self.folder / "work.json", self.data)

    def sessions(self):
        return (self.folder / "sessions").glob("*.json")

    def session(self, sid):
        return self.folder / "sessions" / (digest(sid) + ".json")

    def active(self, personal=False):
        store = self.personal if personal else self.data
        return {row["key"]: row for row in store["history"]}

    def remember(self, key, text, source, personal=False, pin=False):
        prev = self.active(personal).get(key)
        if prev and (prev["text"], prev["pin"]) == (text, pin):
            return prev["id"]
        stamp = now()
        event = dict(
            id=digest(stamp + key)[:12],
            key=key,
            text=text,
            at=stamp,
            source=source,
            pin=pin,
            replaces=prev["id"] if prev else None,
        )
        if personal:
            self.personal["history"].append(event)
            write(self.profile / "values.json", self.personal)
        else:
            self.data["history"].append(event)
            self.save()
        return event["id"]

    def memories(self, personal=False):
        return sorted(
            (v for v in self.active(personal).values() if v["text"]),
            key=lambda v: v["at"],
            reverse=True,
        )


def session_lane(root, session_id, requested=None):
    """An active conversation keeps its original facet even if the default changes."""
    if not session_id:
        return Lane(root, requested)
    path = project(root) / "owners" / (digest(session_id) + ".json")
    owner = read(path, {}).get("facet")
    if owner:
        if requested and owner != requested:
            raise ValueError(
                "Resume this session with its original facet or start a fresh one."
            )
        return Lane(root, owner)
    lane = Lane(root, requested)
    write(path, {"facet": lane.facet})
    return lane
