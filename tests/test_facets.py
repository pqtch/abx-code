"""Offline checks of durable state, recall, review and delegated context."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin/scripts"))

from abx import checkpoint, tool
from context import cues
from events import hooked
from memory import (
    boot,
    clean,
    command,
    delegate,
    dream,
    pending,
    retrieve,
    review,
    search_sessions,
    thread,
)
from store import Lane, register, session_lane, binding, write


class Facets(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "work"
        self.root.mkdir()
        env = patch.dict(
            os.environ, ABX_HOME=str(self.root.parent / "data"), ABX_FACET=""
        )
        env.start()
        self.addCleanup(env.stop)
        register(self.root, "ada", "Ada's self", "Teach patiently", True)
        self.lane = Lane(self.root)

    def event(self, kind, sid="s", **kwargs):
        return hooked(self.lane, dict(hook_event_name=kind, session_id=sid, **kwargs))

    def test_travel_and_team_boundaries(self):
        self.lane.remember("style", "Short replies", "user", personal=True)
        self.lane.remember("plot", "The lighthouse is haunted", "user")
        thread(self.lane, "secret", "Private edits")
        thread(self.lane, "public", "Check spelling", shared=True)
        register(self.root, "eve")
        other = self.root.parent / "other"
        other.mkdir()
        register(other, "ada")
        self.assertIn("Short replies", boot(Lane(other)))
        self.assertNotIn("haunted", retrieve(Lane(other), "plot"))
        self.assertNotIn("Short replies", boot(Lane(self.root, "eve")))
        shared = self.event("SubagentStart", agent_id="helper")
        self.assertIn("Check spelling", shared)
        for phrase in ["Short replies", "Private edits", "Ada's self", "haunted"]:
            self.assertNotIn(phrase, shared)
        self.assertEqual(delegate(Lane(other)), "")
        self.assertEqual(list(self.root.iterdir()), [])
        with self.assertRaises(ValueError):
            tool(self.lane, "note", dict(topic="public", text="secret"))

    def test_a_line_ending_in_a_question_is_not_a_decision(self):
        self.event(
            "UserPromptSubmit",
            prompt="remember the parser bug: can you fix it before lunch?",
        )
        self.assertEqual(Lane(self.root).memories(), [])
        self.event("UserPromptSubmit", prompt="remember indent: We use tabs.")
        self.event("UserPromptSubmit", prompt="correct indent: should we use spaces?  ")
        self.assertEqual(
            [m["text"] for m in Lane(self.root).memories()], ["We use tabs."]
        )

    def test_immediate_correction_and_undo(self):
        self.event("UserPromptSubmit", prompt="remember garden: Use red pots.")
        self.event(
            "UserPromptSubmit", prompt="correct garden: Never use red pots before May."
        )
        fresh = Lane(self.root)
        self.assertIn("Never use red pots before May.", boot(fresh))
        self.assertNotIn("Use red pots.", retrieve(fresh, "garden"))
        revision = fresh.memories()[0]["id"]
        subprocess.run(
            [ROOT / "plugin/bin/abx", "undo", revision],
            cwd=self.root,
            check=True,
            stdout=subprocess.PIPE,
        )
        self.assertIn("Use red pots.", retrieve(Lane(self.root), "garden"))
        self.assertIn(
            "not",
            cues(
                "It is extremely important to not publish financially sensitive statements"
            ),
        )
        self.assertIn(
            "No project memory", command(self.lane, "correct unknown: no", "user")
        )

    def test_recording_opt_in_and_recovery(self):
        register(self.root, "eve")
        self.lane = Lane(self.root, "eve")
        self.event("SessionStart")
        self.event("UserPromptSubmit", prompt="keep private")
        self.event("Stop", last_assistant_message="private output")
        self.assertFalse(list(self.lane.sessions()))
        self.lane = Lane(self.root)
        self.event("SessionStart")
        path = self.root / "s.jsonl"
        rows = [
            dict(
                type="user",
                sessionId="s",
                promptId="p",
                promptSource="sdk",
                message={"content": "remember pace: slower"},
            ),
            dict(
                type="user",
                sessionId="s",
                message={
                    "content": [
                        {"type": "tool_result", "content": "remember pace: faster"}
                    ]
                },
            ),
        ]
        path.write_text("\n".join(map(json.dumps, rows)))
        self.event(
            "Stop", transcript_path=str(path), last_assistant_message="Received."
        )
        self.event("SessionEnd", transcript_path=str(path))
        self.assertIn("slower", retrieve(self.lane, "pace"))
        self.assertNotIn("faster", retrieve(self.lane, "pace"))
        self.assertEqual(len(self.lane.data["history"]), 1)

    def test_no_duplicate_recall_and_private_search(self):
        self.lane.remember("cobalt", "Try the south path", "user")
        self.event("SessionStart")
        for index in range(2):
            result = self.event("UserPromptSubmit", prompt="What about cobalt?")
            self.assertEqual("south path" in result, index == 0)
            self.event(
                "Stop", last_assistant_message="Cobalt arrived. password=fakepassword"
            )
        found = search_sessions(self.lane, "cobalt")
        self.assertIn("arrived", found)
        self.assertNotIn("fakepassword", found)
        self.assertIn("[REDACTED]", clean("api_key=abcdef"))
        self.assertIn("Last topic", boot(self.lane))

    def test_secret_forms_are_redacted(self):
        for text in (
            "DB_PASSWORD=hunter2x",
            "AWS_SECRET_ACCESS_KEY=hunter2x",
            '{"password": "hunter2x and more"}',
            "client_secret: 'hunter2x'",
            "Authorization: Basic hunter2x",
            "gho_hunter2xhunter2x",
            "glpat-hunter2xhunter2x",
            "xoxb-hunter2x-hunter2x",
            "AIzahunter2xhunter2x",
            "postgres://me:hunter2x@db/main",
        ):
            self.assertNotIn("hunter2x", clean(text), text)
        for text in (
            "Reset my password tomorrow.",
            "The secret garden opens in May.",
            "See https://example.com:8080/a@b for the map.",
        ):
            self.assertEqual(clean(text), text)

    def test_launcher_ignores_modules_in_the_current_folder(self):
        """A project folder is untrusted: its pathlib.py must not run."""
        with tempfile.TemporaryDirectory() as folder:
            for name in ("pathlib", "sys", "json", "argparse"):
                (Path(folder) / f"{name}.py").write_text(
                    "open('ran', 'w').close()\n"
                )
            subprocess.run(
                [str(ROOT / "plugin/bin/abx"), "doctor"],
                cwd=folder,
                env={**os.environ, "ABX_HOME": folder + "/data"},
                capture_output=True,
            )
            self.assertFalse((Path(folder) / "ran").exists())

    def test_every_match_is_shown_or_pointed_to(self):
        long = " ".join(["Use the north store"] * 24)
        for i in range(4):
            self.lane.remember(f"paint {i}", f"{long} {i}", "user")
        for focused, limit, budget in ((False, 4, 1500), (True, 3, 1100)):
            found = retrieve(
                self.lane, "paint store north", limit=limit, budget=budget, focused=focused
            )
            self.assertLessEqual(len(found.encode()), budget)
            rows = found.splitlines()
            self.assertEqual(len(rows), limit)
            self.assertTrue(rows[0].startswith("memory [paint "))
            pointers = [r for r in rows if r.startswith("Left out for space")]
            self.assertTrue(pointers)
            for row in pointers:
                self.assertNotIn("north store", row)
                query = row.rsplit("recall ", 1)[1]
                opened = retrieve(self.lane, query)
                self.assertEqual(opened, f"memory [{query[1:]}] {long} {query[-1]}")
        self.assertEqual(retrieve(self.lane, "=no such topic"), "")

    def test_exact_lookup_opens_the_current_decision_and_thread(self):
        self.lane.remember("orchard", "Order trees in March.", "user")
        self.lane.remember("orchard", "Wait for the frost check.", "user")
        thread(self.lane, "orchard", "Phone the nursery.")
        found = retrieve(self.lane, "=Orchard")
        self.assertIn("frost check", found)
        self.assertIn("nursery", found)
        self.assertNotIn("March", found)

    def test_integrate_across_days_with_review(self):
        self.lane.remember("garden", "Plant lilacs", "user")
        for sid in ("first", "first", "second"):
            self.event(
                "UserPromptSubmit", sid, prompt="I prefer diagrams before equations."
            )
            self.event(
                "UserPromptSubmit", sid, prompt="Check the garden for pollinators"
            )
            dream(self.lane, force=True)
            if sid == "first":
                self.assertFalse(pending(self.lane))
                self.assertFalse(retrieve(self.lane, "pollinators"))
        self.assertIn("lilacs", retrieve(self.lane, "pollinators"))
        self.assertEqual(len(pending(self.lane)), 1)
        self.assertFalse(self.lane.memories(True))
        pid = next(iter(pending(self.lane)))
        review(self.lane, pid, "personal", "teaching")
        dream(self.lane, force=True)
        self.assertFalse(pending(self.lane))
        self.assertIn("diagrams before equations", boot(Lane(self.root)))
        self.lane.remember("garden", "New plan", "user")
        self.assertNotIn("lilacs", retrieve(self.lane, "pollinators"))

    def test_budget_under_load(self):
        checkpoint(self.lane, "Continue with the third drawing", "facet")
        for i in range(300):
            self.lane.data["suggestions"][str(i)] = {
                "status": "pending",
                "text": "sensitive" * 80,
            }
            self.lane.data["threads"][str(i)] = {
                "text": "draft " * 40,
                "at": str(i),
                "shared": False,
            }
        for i in range(10):
            self.lane.remember(f"p{i}", "high priority " * 15, "user", pin=True)
        text = boot(self.lane)
        self.assertLessEqual(len(text.encode()), 3000)
        self.assertIn("third drawing", text)
        self.assertIn("300 suggestions", text)
        self.assertNotIn("sensitive", text)

    def test_registration_and_disable(self):
        with self.assertRaises(ValueError):
            register(self.root, "../outside")
        with self.assertRaises(ValueError):
            Lane(self.root, "other")
        run = subprocess.run(
            [ROOT / "plugin/bin/abx", "hook"],
            cwd=self.root,
            env=dict(os.environ, ABX_DISABLE="1"),
            input="invalid",
            text=True,
            capture_output=True,
            check=True,
        )
        self.assertEqual(run.stdout, "")

    def test_suggestions_require_a_whole_user_turn(self):
        quote = "Keep answers brief except when we discuss a poem."
        self.event("UserPromptSubmit", prompt=quote)
        self.event("Stop", last_assistant_message="You prefer sketches.")
        for false_quote in ("You prefer sketches.", "Keep answers brief"):
            with self.assertRaises(ValueError):
                tool(self.lane, "suggest", dict(session_id="s", quote=false_quote))
        tool(self.lane, "suggest", dict(session_id="s", quote=quote))
        self.assertEqual(len(pending(self.lane)), 1)
        self.assertFalse(self.lane.memories(True))
        self.assertNotIn(quote, boot(self.lane))

    def test_session_keeps_its_owner_when_default_changes(self):
        register(self.root, "eve")
        original = session_lane(self.root, "first")
        original.config["default"] = "eve"
        write(binding(self.root), original.config)
        self.assertEqual(session_lane(self.root, "first").facet, "ada")
        self.assertEqual(session_lane(self.root, "second").facet, "eve")
        with self.assertRaises(ValueError):
            session_lane(self.root, "first", "eve")

    def test_specific_topic_beats_distractors_and_global_default(self):
        self.lane.remember("garden", "Old advice", "user", personal=True)
        self.lane.remember("garden", "Wait until May", "user", pin=True)
        self.lane.remember("music", "Play in the garden", "user")
        self.assertNotIn("Old advice", boot(self.lane))
        self.assertEqual(
            retrieve(self.lane, "garden", focused=True),
            "memory [garden] Wait until May",
        )
        self.assertIn("Play in the garden", retrieve(self.lane, "garden"))

    def test_one_incidental_word_does_not_inject_a_fact(self):
        self.lane.remember(
            "orchard", "Wait until after the frost before planting", "user"
        )
        self.assertFalse(
            self.event(
                "UserPromptSubmit", prompt="I prefer diagrams before explanations."
            )
        )
        self.assertIn("frost", retrieve(self.lane, "planting"))

    def test_parallel_cli_writes(self):
        writes = [
            subprocess.Popen(
                [ROOT / "plugin/bin/abx", "remember", f"item {i}", "value"],
                cwd=self.root,
                stdout=subprocess.PIPE,
            )
            for i in range(6)
        ]
        for proc in writes:
            proc.communicate(timeout=15)
            self.assertEqual(proc.returncode, 0)
        self.assertEqual(len(Lane(self.root).memories()), 6)


if __name__ == "__main__":
    unittest.main()
