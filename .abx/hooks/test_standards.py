#!/usr/bin/env python3
"""test_standards — drives standards.py as the hook does (JSON on stdin) in a temp copy of .abx/.

Run: python3 -m unittest .abx/hooks/test_standards.py     (from the repo root)
"""
import json, os, shutil, subprocess, sys, tempfile, unittest

SRC = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))   # the repo's .abx/
TWO = '.abx/prompt/CLAUDE.md'                                         # matches the index and prompt kinds


class Hook(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='abx-standards-test-')
        shutil.copytree(SRC, os.path.join(self.root, '.abx'), ignore=shutil.ignore_patterns('state', '__pycache__'))
        self.script = os.path.join(self.root, '.abx/hooks/standards.py')

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def call(self, rel, content, session='s1'):
        data = {'hook_event_name': 'PreToolUse', 'tool_name': 'Write', 'session_id': session,
                'tool_input': {'file_path': os.path.join(self.root, rel), 'content': content}}
        r = subprocess.run([sys.executable, self.script], input=json.dumps(data), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stderr, '')
        if not r.stdout.strip():
            return None
        out = json.loads(r.stdout)['hookSpecificOutput']
        self.assertEqual(out['permissionDecision'], 'deny')
        return out['permissionDecisionReason']

    def test_two_kinds_refused_once_with_both_texts(self):
        first = self.call(TWO, 'Some text\n')
        self.assertIn('[standard: index]', first)
        self.assertIn('[standard: prompt]', first)

    def test_second_call_runs_both_checks(self):
        self.call(TWO, 'x')
        # 'x' breaks both: the index check wants a title, the prompt check refuses a stray file
        second = self.call(TWO, 'x')
        self.assertIsNotNone(second)
        self.assertNotIn('[standard:', second)
        self.assertIn('index standard', second)
        self.assertIn('prompt standard', second)

    def test_bad_prompt_claude_md_refused_by_prompt_check(self):
        self.call(TWO, 'x')
        msg = self.call(TWO, 'x')
        self.assertIn('.abx/prompt/CLAUDE.md', msg)
        self.assertIn('stray file', msg)

    def test_one_kind_path_unchanged(self):
        rel = '.abx/prompt/sections/a.md'
        self.assertIn('[standard: prompt]', self.call(rel, 'A text'))
        self.assertIsNone(self.call(rel, 'A text'))


if __name__ == '__main__':
    unittest.main()
