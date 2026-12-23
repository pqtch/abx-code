#!/usr/bin/env python3
"""test_memory — drives memory.py as Claude Code does (JSON on stdin) against a temp copy of the hook.

Run: python3 .abx/hooks/test_memory.py     (from the repo root)
"""
import json, os, shutil, subprocess, sys, tempfile, unittest

HOOK = os.path.join(os.path.dirname(os.path.realpath(__file__)), 'memory.py')
ROW = 'feedback_check-first.md: before trusting an old memory\n'


class Memory(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='abx-memory-test-')
        os.makedirs(os.path.join(self.root, '.abx/hooks'))
        self.script = os.path.join(self.root, '.abx/hooks/memory.py')
        shutil.copy(HOOK, self.script)

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def lane(self, facet, index=None):
        d = os.path.join(self.root, '.abx/facets', facet, 'memory')
        os.makedirs(d)
        if index is not None:
            with open(os.path.join(d, 'MEMORY.md'), 'w') as out:
                out.write(index)

    def run_hook(self, payload=None, facet=None):
        env = {k: v for k, v in os.environ.items() if k != 'ABX_FACET'}
        if facet:
            env['ABX_FACET'] = facet
        data = {'hook_event_name': 'SessionStart', 'source': 'startup', **(payload or {})}
        r = subprocess.run([sys.executable, self.script], input=json.dumps(data), capture_output=True, text=True, env=env)
        self.assertEqual(r.returncode, 0, r.stderr)
        if not r.stdout.strip():
            return None
        out = json.loads(r.stdout)['hookSpecificOutput']
        self.assertEqual(out['hookEventName'], 'SessionStart')
        return out['additionalContext']

    def test_no_facets_says_nothing(self):
        self.assertIsNone(self.run_hook())

    def test_env_facet_index_injected(self):
        self.lane('ada', ROW)
        ctx = self.run_hook(facet='ada')
        self.assertIn('you are ada', ctx)
        self.assertIn(ROW.strip(), ctx)

    def test_agent_type_beats_inherited_env(self):
        self.lane('ada', ROW)
        self.lane('bo', 'reference_other.md: never\n')
        ctx = self.run_hook({'agent_type': 'ada'}, facet='bo')
        self.assertIn(ROW.strip(), ctx)
        self.assertNotIn('reference_other.md', ctx)

    def test_unchosen_is_loud(self):
        self.lane('ada', ROW)
        ctx = self.run_hook()
        self.assertIn('none loaded', ctx)
        self.assertIn('ada', ctx)

    def test_unknown_facet_and_missing_index_are_loud(self):
        self.lane('ada')
        self.assertIn('does not exist', self.run_hook(facet='zed'))
        self.assertIn('MEMORY.md does not exist', self.run_hook(facet='ada'))

    def test_oversized_index_points_at_file_not_injected(self):
        self.lane('ada', ROW * 400)
        ctx = self.run_hook(facet='ada')
        self.assertLess(len(ctx), 10000)
        self.assertIn('too long to inject', ctx)
        self.assertNotIn('before trusting', ctx)


if __name__ == '__main__':
    unittest.main()
