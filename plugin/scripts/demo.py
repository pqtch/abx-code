"""A reproducible walk through two relationships. No account or project changes."""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

from events import hooked
from memory import boot, delegate, dream, pending, retrieve, review
from store import Lane, register


def run(base):
    os.environ["ABX_HOME"] = str(base / "local")
    garden, music = base / "garden", base / "music"
    garden.mkdir()
    music.mkdir()
    register(garden, "ada", "I am Ada. We make things together.", record=True)
    register(garden, "kit", "I am Kit. I work on illustrations.")
    register(music, "ada")
    ada = Lane(garden, "ada")

    def say(session, prompt):
        response = hooked(
            ada,
            {
                "session_id": session,
                "hook_event_name": "UserPromptSubmit",
                "prompt": prompt,
            },
        )
        print("You   ", prompt)
        if response:
            print("ABX   ", response)

    print("\n1 · The garden plan")
    say("first", "remember orchard: Order pear trees in March.")
    say("first", "thread spring: Draw the planting plan.")
    say("first", "I prefer diagrams before explanations.")
    say("first", "Can we fit pollinators into the orchard?")
    print("\n2 · A change of plan")
    ada = Lane(garden, "ada")
    say("second", "correct orchard: Never order trees before the April frost check.")
    say("second", "I prefer diagrams before explanations.")
    say("second", "Which pollinators suit the orchard?")
    say(
        "second",
        "share thread illustration: Draw a pear blossom for the planting guide.",
    )
    print("\n3 · Local integration and a simulated approval")
    dream(ada, force=True)
    pid = next(iter(pending(ada)))
    print("Review", pending(ada)[pid]["text"], "· confirmed in two sessions")
    review(ada, pid, "personal", "presentation")
    print("\n4 · A fresh conversation about pollinators")
    fresh = Lane(garden, "ada")
    print(retrieve(fresh, "pollinators"))
    print("\n5 · Background added for a subagent")
    print(delegate(fresh))
    print("\n6 · The same facet in a music project")
    print(boot(Lane(music)))
    print("\n7 · A second facet in the original folder")
    print(boot(Lane(garden, "kit")))
    print("\nThe example used temporary files. Your projects are unchanged.")


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        run(Path(folder))
