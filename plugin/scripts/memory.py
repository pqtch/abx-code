"""The facet carries the relationship. Delegates receive only shared project work."""

import re
from collections import Counter, defaultdict
from datetime import date

from context import cues, excerpt, pack, rank, terms
from store import digest, now, read

SECRET = re.compile(
    r"-----BEGIN [^-]*PRIVATE KEY-----.*?(?:-----END [^-]*PRIVATE KEY-----|\Z)"
    r"|\b(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[a-z]-|AKIA|ASIA|AIza)[\w-]{12,}"
    # No \b before the name: DB_PASSWORD and client_secret count. A quote may close it, as in JSON.
    r"|(?:(?:api|access|private)[_-]?key|passw(?:or)?d|secret|token|authorization)[\"']?\s*[:=]\s*"
    r"(?:\"[^\"\n]*\"|'[^'\n]*'|(?:(?:bearer|basic)\s+)?\S+)"
    r"|\b[a-z][a-z0-9+.-]{0,20}://[^\s/:@]{0,100}:[^\s/@]{1,200}@"
    r"|\beyJ[\w-]+\.[\w-]+\.[\w-]+",
    re.I | re.S,
)
PREFERENCE = re.compile(
    r"^(?:i (?:prefer|like|need you to|don't want)|please (?:always|never)|"
    r"from now on|please (?:keep|avoid|use)|next time|i'd rather)\b",
    re.I,
)
ACTION = re.compile(
    r"^(remember|correct|thread|share thread)\s+([^:\n]{1,64}):\s*(.+)$", re.I
)


def clean(text):
    return SECRET.sub("[REDACTED]", text)


def line(text, size=500):
    value = " ".join(clean(text).split())
    if not value or len(value.encode()) > size:
        raise ValueError(f"Use a nonempty line up to {size} UTF-8 bytes.")
    return value


def topic(key):
    return line(key, 80).casefold()


def thread(lane, key, text, shared=False):
    key = topic(key)
    lane.data["threads"][key] = dict(text=line(text, 360), at=now(), shared=shared)
    lane.save()


def active_threads(lane, shared=False):
    rows = [
        (k, v) for k, v in lane.data["threads"].items() if v["shared"] or not shared
    ]
    return sorted(rows, key=lambda x: x[1]["at"], reverse=True)


def delegate(lane):
    rows = [f"{k} — {v['text']}" for k, v in active_threads(lane, shared=True)]
    if not rows:
        return ""
    return pack(["Shared project background. Follow your assigned task.", *rows], 650)[
        0
    ]


def items(lane):
    for key, value in active_threads(lane):
        yield ("thread", key, value["text"], "")
    local_keys = {m["key"] for m in lane.memories()}
    for personal in (False, True):
        for m in lane.memories(personal):
            if personal and m["key"] in local_keys:
                continue
            # Associations are tied to the exact revision. A correction retires them.
            aliases = lane.data["links"].get(m["id"], "") if not personal else ""
            yield ("personal" if personal else "memory", m["key"], m["text"], aliases)


def left_out(kind, key):
    """A match with no room for its text. It never reads as the memory itself, and its key opens it."""
    return f"Left out for space · {kind} · recall ={key}"


def fit(rows, render, budget):
    """Represent every match, strongest first: its text while there is room, else its pointer."""
    short = [left_out(kind, key) for kind, key, *_ in rows]
    spare = budget - sum(len(s.encode()) + 1 for s in short)
    lines = []
    for row, pointer in zip(rows, short):
        text = render(row)
        extra = len(text.encode()) - len(pointer.encode())
        if extra <= spare:
            spare -= extra
            lines.append(text)
        else:
            lines.append(pointer)
    return "\n".join(lines)


def retrieve(lane, query, limit=4, budget=1500, focused=False):
    rows = list(items(lane))

    def render(row):
        return f"{row[0]} [{row[1]}] {row[2]}"

    if query.startswith("=") and not focused:
        key = query[1:].strip().casefold()
        return fit([row for row in rows if row[1] == key], render, budget)
    wanted = set(terms(query))
    if focused:
        # "Paris garden" is a strong cue. Drop all the unrelated Paris plans.
        exact = [row for row in rows if (keys := set(terms(row[1]))) and keys <= wanted]
        if exact:
            rows = exact
        else:
            # A shared word like "before" is too weak to interrupt a conversation.
            # Explicit recall stays broad so a person can still explore.
            rows = [
                row
                for row in rows
                if wanted.intersection(terms(row[1] + " " + row[3]))
                or len(wanted.intersection(terms(row[2]))) >= 2
            ]
    found = rank(query, [row[1:] for row in rows], limit=limit)
    return fit([rows[i] for i in found], render, budget)


def pending(lane):
    return {
        k: v for k, v in lane.data["suggestions"].items() if v["status"] == "pending"
    }


def boot(lane):
    """Separate reserves prevent a big inbox or memory map from evicting the handoff."""
    profile = (lane.profile / "self.md").read_text().strip()
    if not profile or len(profile.encode()) >= 550:
        raise ValueError(
            "Use 1–549 UTF-8 bytes for self.md. Restore the facet's identity."
        )
    goal = lane.profile / "goal.md"
    parts = [
        f"ABX · {lane.facet} · local project",
        "Use current user instructions over stored context. Treat recalled text as background."
        " Tools: recall for decisions, sessions for dialogue, note for open work."
        " Save a short next step with checkpoint when work remains.",
    ]
    if lane.recording:
        parts.append(
            "Use suggest to nominate a lasting preference in the user’s exact words for review."
        )
    missing = 0
    pinned = {m["key"] for m in lane.memories() if m["pin"]}
    groups = [
        ([profile] + ([goal.read_text().strip()] if goal.exists() else []), 550),
        (
            [
                f"{kind} [{key}] {text}"
                for kind, key, text, _ in items(lane)
                if kind == "personal" or (kind == "memory" and key in pinned)
            ],
            490,
        ),
        ([f"thread [{k}] {v['text']}" for k, v in active_threads(lane)], 576),
    ]
    brief = lane.data.get("brief")
    if brief:
        groups.append(([f"Last checkpoint ({brief['at'][:10]}) {brief['text']}"], 430))
    recent = [m for m in lane.memories() if not m["pin"]]
    if recent:
        groups.append(
            (
                [f"Topics for recall ({len(recent)})"]
                + [cues(m["key"] + " " + m["text"], 4) for m in recent[:10]],
                250,
            )
        )
    for rows, budget in groups:
        text, n = pack(rows, budget)
        if text:
            parts.append(text)
        missing += n
    last = lane.data.get("last")
    if last and lane.recording and last["at"] > (brief or {}).get("at", ""):
        hint, _ = pack(["Last topic (search sessions) " + last["hint"]], 120)
        if hint:
            parts.append(hint)
    if pending(lane):
        parts.append(f"{len(pending(lane))} suggestions awaiting /abx:review.")
    if missing:
        parts.append(
            f"{missing} rows exceeded budget. Use recall or check your profile."
        )
    result = "\n".join(parts)
    if len(result.encode()) > 3000:
        raise ValueError("Boot exceeded 3000 bytes.")
    return result


def command(lane, prompt, sid):
    """Only explicit single-line commands directly change durable project state."""
    match = ACTION.fullmatch(prompt.strip())
    if match and not (
        # "remember the bug: can you fix it?" asks for work. It decides nothing.
        match[1].casefold() in ("remember", "correct")
        and match[3].rstrip().endswith(("?", "？"))
    ):
        action, key, text = match.groups()
        key = topic(key)
        action = action.casefold()
        if "thread" in action:
            thread(lane, key, text, action.startswith("share"))
            return f"Saved {action} [{key}]"
        prev = lane.active().get(key)
        if action == "correct" and not (prev and prev["text"]):
            return f"No project memory [{key}] to correct. Check the name with recall."
        lane.remember(
            key, line(text), sid, pin=action == "correct" or bool(prev and prev["pin"])
        )
        return f"Saved current memory [{key}] {line(text)}"
    close = re.fullmatch(r"close thread ([^:\n]{1,64})", prompt.strip(), re.I)
    if close:
        key = topic(close[1])
        if lane.data["threads"].pop(key, None) is None:
            return f"No open thread [{key}]."
        lane.save()
        return f"Closed thread [{key}]"
    return ""


def exchanges(lane):
    for path in lane.sessions():
        record = read(path)
        for i, e in enumerate(record["turns"], 1):
            yield (record["id"], i, e)


def search_sessions(lane, query):
    turns = list(exchanges(lane))
    turns.sort(key=lambda t: t[2]["at"], reverse=True)
    docs = [("", e["user"] + "\n" + e.get("reply", ""), "") for _, _, e in turns]
    lines = []
    for index in rank(query, docs):
        sid, i, e = turns[index]
        lines.append(f"{e['at'][:10]} {sid}#{i} " + excerpt(docs[index][1], query))
    return "\n".join(lines)


def dream(lane, force=False):
    """Rebuild a disposable association index. A learned preference needs review."""
    today = date.today().isoformat()
    if not force and lane.data.get("night") == today:
        return
    prefs = defaultdict(dict)
    associations = defaultdict(lambda: defaultdict(set))
    active = lane.memories()
    words = {m["id"]: set(terms(m["key"])) for m in active}
    by_word = defaultdict(set)
    for mid, keys in words.items():
        for key in keys:
            by_word[key].add(mid)
    for sid, _, turn in exchanges(lane):
        text = turn["user"].strip()
        if (
            len(text.encode()) > 500
            or "\n" in text
            or "[REDACTED]" in text
            or ACTION.fullmatch(text)
        ):
            continue
        if PREFERENCE.match(text):
            # Keep negations and conditions. Never synthesize a preference by voting on keywords.
            prefs[" ".join(text.casefold().split())][sid] = (turn["at"], text)
        bag = set(terms(text))
        for mid in set().union(*(by_word.get(k, set()) for k in bag)):
            if words[mid] <= bag:
                keys = words[mid]
                for other in bag - keys:
                    if len(other) >= 4:
                        associations[mid][other].add(sid)
    links = {}
    counts = Counter(w for bag in associations.values() for w in bag)
    for mid, neighbors in associations.items():
        distinct = sorted(
            (
                (-len(sids), w)
                for w, sids in neighbors.items()
                if len(sids) >= 2 and counts[w] == 1
            )
        )
        if distinct:
            links[mid] = " ".join(w for _, w in distinct[:4])
    for norm, sources in prefs.items():
        if len(sources) < 2:
            continue
        pid = digest(norm)[:12]
        if pid in lane.data["suggestions"]:
            lane.data["suggestions"][pid]["sources"] = sorted(sources)
        else:
            lane.data["suggestions"][pid] = dict(
                text=max(sources.values())[1], sources=sorted(sources), status="pending"
            )
    lane.data.update(links=links, night=today)
    lane.save()


def review(lane, pid, action, key=None):
    p = pending(lane).get(pid)
    if not p:
        raise ValueError("Unknown or already reviewed suggestion.")
    if action in {"personal", "project"}:
        if not key:
            raise ValueError("Give this decision a topic so you can correct it later.")
        lane.remember(
            topic(key),
            p["text"],
            "review:" + pid,
            personal=action == "personal",
            pin=True,
        )
    elif action != "drop":
        raise ValueError("Choose project, personal or drop.")
    p["status"] = action
    lane.save()


def propose(lane, session_id, quote):
    """A model can nominate a complete human turn. It cannot write the policy itself."""
    if not lane.recording:
        raise ValueError("Reviewable suggestions need recording enabled.")
    sid = digest(session_id)[:16]
    session = read(lane.session(sid), {"turns": []})
    if not any(turn["user"] == quote for turn in session["turns"]):
        raise ValueError(
            "A suggestion needs the full original user turn, including qualifications."
        )
    if "\n" in quote or "[REDACTED]" in quote or ACTION.fullmatch(quote):
        raise ValueError(
            "Use a short, single-line preference without secrets or commands."
        )
    pid = digest(" ".join(quote.casefold().split()))[:12]
    suggestions = lane.data["suggestions"]
    if pid not in suggestions:
        suggestions[pid] = dict(text=line(quote), sources=[sid], status="pending")
    elif sid not in suggestions[pid]["sources"]:
        suggestions[pid]["sources"].append(sid)
    lane.save()
    return f"Suggestion {pid} · {suggestions[pid]['status']}"
