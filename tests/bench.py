"""Synthetic context cost and lookup coverage. Optional cl100k proxy, never billed tokens."""

import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugin/scripts"))
from memory import boot, retrieve
from store import Lane, register

try:
    import tiktoken
except ImportError:

    def measure(text):
        return len(text.encode())

    unit = "bytes"
else:
    encoder = tiktoken.get_encoding("cl100k_base")

    def measure(text):
        return len(encoder.encode(text))

    unit = "cl100k proxy tokens"

TOPICS = [
    "garden",
    "reading",
    "violin",
    "portrait",
    "research",
    "pottery",
    "travel",
    "bakery",
    "birthday",
    "wedding",
    "concert",
    "hiking",
    "writing",
    "dancing",
    "drawing",
    "sailing",
    "stargazing",
    "family",
    "studio",
    "language",
]
PLACES = "Paris Rome Lyon Milan Berlin Lisbon Vienna Oslo Boston Tokyo Cairo Denver Memphis Austin Sydney Montreal Athens Kyoto Prague Toronto London Seoul Turin Lima Delhi".split()


def bench(n):
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["ABX_HOME"] = tmp
        root = Path(tmp)
        register(root, "ada")
        lane = Lane(root)
        rows = []
        probes = []
        for i in range(n):
            what, place = TOPICS[i % len(TOPICS)], PLACES[i // len(TOPICS)]
            key = f"{what} {place}".lower()
            text = f"Never schedule the {what} session in {place} before {8 + i % 4} am on {i % 28 + 1} July."
            rows.append(f"{key} — {text}")
            probes.append((f"Can we pick up {place} and the {what} again?", text))
            lane.data["history"].append(
                dict(key=key, at=str(i).zfill(4), text=text, pin=False, id=str(i))
            )
        opening = boot(lane)
        queries = probes[:: max(1, n // 40)]
        baseline = [retrieve(lane, query, limit=3, budget=1100) for query, _ in queries]
        results = [
            retrieve(lane, query, limit=3, budget=1100, focused=True)
            for query, _ in queries
        ]
        exact = sum(
            text in result.splitlines()[0]
            for (_, text), result in zip(queries, results)
        )
        sizes = [measure(r) for r in results]
        print(
            json.dumps(
                dict(
                    n=n,
                    unit=unit,
                    full=measure("\n".join(rows)),
                    boot=measure(opening),
                    unfiltered=round(sum(map(measure, baseline)) / len(queries)),
                    mean_recall=round(sum(sizes) / len(sizes)),
                    first=exact,
                    probes=len(queries),
                )
            )
        )
        assert len(opening.encode()) <= 3000
        assert exact == len(queries)


if __name__ == "__main__":
    for size in (20, 100, 500):
        bench(size)
