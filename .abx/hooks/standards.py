#!/usr/bin/env python3
"""standards.py — puts a standard in front of the model at the moment it applies, and refuses work that breaks it.

Usage: standards.py                 a Claude Code hook (PreToolUse, PreCompact): the hook's JSON on stdin
       standards.py --check-all     run every standard's full check over the repo (exit 1 if any fails)
Wired in .claude/settings.json. What fires when is standards.json beside this file:
- PreToolUse, Write/Edit on a matching path, or Bash running git commit: the first time in a session, the call is
  refused once with the standard's text as the reason, so the model reads it before it writes; the retry passes
  to the check. After that, every matching write is judged by the standard's check, and a malformed one is refused
  with the check's lines. On git commit, the staged files are judged, and a -m subject.
- PreCompact: the standard's text is printed, which Claude Code adds to the compaction's instructions.
A missing file named in standards.json is said in the text, never skipped silently. Exit 0 always as a hook:
a crash here prints its error and lets the call through, so a broken hook never blocks all work.
"""
import json, os, re, shlex, subprocess, sys

HERE = os.path.dirname(os.path.realpath(__file__))
ABX = os.path.dirname(HERE)
ROOT = os.path.dirname(ABX)
STATE = os.path.join(ABX, 'state', 'standards-seen')


def load():
    with open(os.path.join(HERE, 'standards.json')) as f:
        return {k: v for k, v in json.load(f).items() if not k.startswith('_')}


def text_of(kind, spec):
    parts = []
    for rel in spec.get('inject', []):
        p = os.path.join(ABX, rel)
        if os.path.isfile(p):
            parts.append(f'--- .abx/{rel} ---\n' + open(p, errors='replace').read().strip())
        else:
            parts.append(f'--- .abx/{rel} --- (MISSING: standards.json names it, but the file is not there)')
    inj = spec.get('inject', [])
    sp = os.path.join(ABX, os.path.dirname(inj[0]), 'spec.json') if inj else ''
    if sp and os.path.isfile(sp):
        try:
            parts.append('--- rules (spec.json) ---\n' + render_rules(json.load(open(sp))))
        except (OSError, ValueError) as e:
            parts.append(f'--- rules (spec.json) --- (UNREADABLE: {e})')
    return f'[standard: {kind}]\n' + '\n\n'.join(parts)


def render_rules(d, skip=('regex', 'pattern', 'problem', 'message')):
    """One line per rule text found anywhere in spec.json, with its examples."""
    types = ', '.join(d.get('types', []))
    out = []
    def walk(x):
        if isinstance(x, dict):
            if isinstance(x.get('text'), str):
                line = '- ' + x['text'].replace('{types}', types)
                if x.get('examples'):
                    line += ' e.g. ' + '; '.join(x['examples'])
                out.append(line)
            for k, v in x.items():
                if k != 'text':
                    walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(d)
    for k, v in d.get('forbidden_types', {}).items():
        out.append(f"- type: {k} is refused; use {v['use']}.")
    return '\n'.join(out)


def first_time(session, kind):
    """True the first time this session meets this standard; records it."""
    safe = re.sub(r'[^A-Za-z0-9_-]', '_', session or 'nosession')
    mark = os.path.join(STATE, f'{safe}.{kind}')
    if os.path.exists(mark):
        return False
    os.makedirs(STATE, exist_ok=True)
    open(mark, 'w').close()
    return True


def run_check(spec, args, stdin=None):
    script = os.path.join(ABX, spec['check'])
    r = subprocess.run([script, *args], input=stdin, capture_output=True, text=True, cwd=ROOT, timeout=15)
    return r.returncode, (r.stdout + r.stderr).strip()


def deny(reason):
    print(json.dumps({'hookSpecificOutput': {'hookEventName': 'PreToolUse', 'permissionDecision': 'deny',
                                             'permissionDecisionReason': reason}}))


def proposed(tool, ti, path):
    """The file's content as it would be after this Write or Edit, or None if it can't be worked out."""
    if tool == 'Write':
        return ti.get('content', '')
    try:
        cur = open(path, errors='replace').read()
    except OSError:
        cur = ''
    old, new = ti.get('old_string', ''), ti.get('new_string', '')
    if old == '' or old not in cur:
        return None                       # the Edit itself will fail, with its own words
    return cur.replace(old, new) if ti.get('replace_all') else cur.replace(old, new, 1)


def commit_subject(cmd):
    try:
        toks = shlex.split(cmd)
    except ValueError:
        return None
    for i, t in enumerate(toks):
        if t in ('-m', '--message') and i + 1 < len(toks):
            return toks[i + 1]
        if t.startswith('--message='):
            return t.split('=', 1)[1]
        if re.match(r'^-[a-zA-Z]*m$', t) and i + 1 < len(toks):   # -am "..."
            return toks[i + 1]
        if t.startswith('-m') and len(t) > 2:
            return t[2:]
    return None


def staged_problems(std):
    try:
        names = subprocess.run(['git', '-C', ROOT, 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
                               capture_output=True, text=True, check=True).stdout.split('\0')
    except (OSError, subprocess.CalledProcessError):
        return []
    out, lanes = [], []
    for n in filter(None, names):
        for kind, spec in std.items():
            if 'path' not in spec or 'check' not in spec or not re.search(spec['path'], n):
                continue
            blob = subprocess.run(['git', '-C', ROOT, 'show', f':{n}'], capture_output=True, text=True).stdout
            code, msg = run_check(spec, ['--stdin', n], blob)
            if code == 1:
                out.append(msg)
            if kind == 'memory':
                lane = os.path.dirname(os.path.join(ROOT, n))
                if lane not in lanes:
                    lanes.append(lane)
    for lane in lanes:                    # a lane as a whole: every row points at a file, every file has a row
        code, msg = run_check(std['memory'], [lane])
        if code == 1:
            out.append(msg)
    return out


def hook(data):
    std = load()
    event = data.get('hook_event_name')
    if event == 'PreCompact':
        for kind, spec in std.items():
            if spec.get('event') == 'PreCompact':
                print(text_of(kind, spec))
        return
    if event != 'PreToolUse':
        return
    tool, ti, session = data.get('tool_name'), data.get('tool_input') or {}, data.get('session_id')
    matched, path, rel = [], '', ''
    for kind, spec in std.items():
        if tool not in spec.get('tools', []):
            continue
        if tool == 'Bash':
            cmd = ti.get('command', '')
            if not re.search(spec.get('command', r'(?!)'), cmd):
                continue
            if first_time(session, kind):
                deny(text_of(kind, spec) + '\n\nThis is the standard for what you are about to do. Read it, then run the same command again.')
                return
            probs = staged_problems(std)
            subj = commit_subject(cmd)
            if subj is not None and 'check' in spec:
                code, msg = run_check(spec, ['--subject', subj])
                if code == 1:
                    probs.append(msg)
            if probs:
                deny('The commit breaks a standard; fix these, then commit again:\n' + '\n'.join(probs))
            return
        path = ti.get('file_path', '')
        rel = os.path.relpath(os.path.realpath(path), ROOT) if path else ''
        if rel and not rel.startswith('..') and re.search(spec.get('path', r'(?!)'), rel):
            matched.append((kind, spec))
    if not matched:
        return
    unseen = [(k, sp) for k, sp in matched if first_time(session, k)]   # every matching kind is judged, not just the first
    if unseen:
        deny('\n\n'.join(text_of(k, sp) for k, sp in unseen)
             + '\n\nThis is the standard for the file you are about to write. Read it, then make the same call again (changed if the standard asks).')
        return
    content = proposed(tool, ti, path)
    if content is None:
        return
    msgs = []
    for kind, spec in matched:
        if 'check' in spec:
            code, msg = run_check(spec, ['--stdin', rel], content)
            if code == 1:
                msgs.append(f'This write breaks the {kind} standard ({spec["check"]}); fix it and write again:\n{msg}')
    if msgs:
        deny('\n\n'.join(msgs))


def check_all():
    bad = 0
    for kind, spec in load().items():
        if 'check' not in spec or spec['check'].startswith('standards/git/'):
            continue
        code, msg = run_check(spec, [])
        print(msg)
        bad |= code != 0
    return 1 if bad else 0


if __name__ == '__main__':
    if sys.argv[1:] == ['--check-all']:
        sys.exit(check_all())
    try:
        hook(json.load(sys.stdin))
    except Exception as e:  # a broken hook must say so and let the call through
        print(f'standards.py failed, so no standard was applied: {type(e).__name__}: {e}', file=sys.stderr)
    sys.exit(0)
