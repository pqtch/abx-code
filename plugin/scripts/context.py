"""Retrieve by distinctive words. Always open decisions in their original wording."""

import collections
import math
import re

FILLER = set(
    """
a an the to at for and of with by on from in into it its is was are were be been this
that these those am i you your we our me my they their he she his her us as just can
could should would please do did about go let's tell show what how where which there
remember want like again when know take pick up back continue resume let's need work
""".split()
)
WORD = re.compile(r"[^\W_]+(?:['’.-][^\W_]+)*", re.UNICODE)


def terms(text):
    for token in WORD.findall(text):
        # Preserve a compound for exact match and allow a fragment as a cue.
        token = token.casefold().replace("’", "'")
        for key in dict.fromkeys([token, *re.split(r"[.-]", token)]):
            if key and key not in FILLER:
                yield key


def cues(text, limit=7):
    """Index words only. A cue is never a fact or an instruction."""
    unique = list(dict.fromkeys(terms(text)))
    order = sorted(
        range(len(unique)),
        key=lambda i: (
            unique[i] not in {"no", "never", "not", "without", "except", "only"},
            not any(c.isdigit() for c in unique[i]),
            -min(len(unique[i]), 12),
        ),
    )
    return " ".join(unique[i] for i in sorted(order[:limit]))


def rank(query, docs, limit=5):
    """BM25 over (key, text, aliases) tuples. Prefer exact topic names."""
    wanted = set(terms(query))
    if not wanted:
        return []
    freq = collections.Counter()
    counts = []
    for key, body, aliases in docs:
        bag = collections.Counter(terms(f"{key} {key} {body} {aliases}"))
        freq.update(bag.keys())
        counts.append(bag)
    n = len(counts)
    average = sum(c.total() for c in counts) / max(n, 1) or 1
    scored = []
    for i, (bag, (key, _, _)) in enumerate(zip(counts, docs)):
        matched = wanted.intersection(bag)
        if not matched:
            continue
        norm = 1.2 * (0.25 + 0.75 * bag.total() / average)
        score = sum(
            math.log((n + 1) / (freq[w] + 0.5)) * bag[w] * 2.2 / (bag[w] + norm)
            for w in sorted(matched)
        )
        title = set(terms(key))
        if title and title <= wanted:
            score += 4
        scored.append((score, -i))
    return [-i for _, i in sorted(scored, reverse=True)[:limit]]


def pack(lines, budget):
    """Drop complete rows only. UTF-8 bytes give a conservative bound for byte BPE."""
    out = []
    skipped = 0
    for line in lines:
        cost = len(line.encode()) + 1
        if cost > budget:
            skipped += 1
            continue
        out.append(line)
        budget -= cost
    return "\n".join(out), skipped


def excerpt(text, query, length=320):
    if len(text) <= length:
        return text
    keys = set(terms(query))
    pos = next(
        (m.start() for m in WORD.finditer(text) if m.group().casefold() in keys), 0
    )
    left = max(0, min(pos - length // 3, len(text) - length))
    return (
        ("…" if left else "")
        + text[left : left + length]
        + ("…" if left + length < len(text) else "")
    )
