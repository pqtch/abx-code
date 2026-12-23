import { test, expect } from 'claude-code/testing';
import { loadFolder, composeSections, describeTool, deferredOf, frontmatter, sectionId, stateOf, type Fs, type ComposeSection } from './folder';

/** An in-memory Fs over a map of absolute path to text. */
function memfs(files: Record<string, string>): Fs {
  const dirs = new Set<string>();
  for (const p of Object.keys(files)) for (let i = p.indexOf('/', 1); i > 0; i = p.indexOf('/', i + 1)) dirs.add(p.slice(0, i));
  return {
    exists: async (p) => p in files || dirs.has(p),
    read: async (p) => { if (!(p in files)) throw new Error('ENOENT ' + p); return files[p]!; },
    list: async (d) => {
      const seen = new Map<string, string>();
      for (const p of Object.keys(files)) if (p.startsWith(d + '/')) { const rest = p.slice(d.length + 1); const n = rest.split('/')[0]!; seen.set(n, rest.includes('/') ? 'directory' : 'file'); }
      return [...seen].map(([name, kind]) => ({ name, kind }));
    },
  };
}
const P = '/r/.abx/prompt';
const native: ComposeSection[] = [
  { id: 'intro', text: 'I', scope: 'shared' }, { id: 'memory', text: 'M', scope: 'session' }, { id: 'env', text: 'E', scope: 'session' },
];

test('no folder: inert (null)', async () => {
  expect(await loadFolder(memfs({ '/r/x': '1' }), '/r', null)).toBe(null);
});

test('sections: NN- orders and is not the id; frontmatter is stripped; they follow the native ones as session', async () => {
  const l = (await loadFolder(memfs({
    [P + '/sections/20-b.md']: 'B text', [P + '/sections/10-a.md']: '---\ndescription: x\n---\nA text\n', [P + '/sections/plain.md']: 'P',
  }), '/r', null))!;
  expect(l.sections.map((s) => s.id)).toEqual(['a', 'b', 'plain']);
  expect(l.sections[0]!.text).toBe('A text');
  expect(sectionId('07-x.md')).toBe('x');
  const c = composeSections(l, native);
  expect(c.sections.map((s) => s.id)).toEqual(['intro', 'memory', 'env', 'prompt:a', 'prompt:b', 'prompt:plain']);
  expect(c.sections.at(-1)!.scope).toBe('session');
  expect(composeSections(l, c.sections).sections).toEqual(c.sections); // fired twice: no duplicates
});

test('cut: a native section goes; a cut id that is not there is unmatched', async () => {
  const l = (await loadFolder(memfs({ [P + '/cut.json']: JSON.stringify({ sections: { memory: 'r', gone: 'r' }, tools: { WebSearch: 'r' } }) }), '/r', null))!;
  const c = composeSections(l, native);
  expect(c.sections.map((s) => s.id)).toEqual(['intro', 'env']);
  expect(c.unmatched).toEqual(['gone']);
  const s = stateOf(l, ['intro', 'memory', 'env'], ['Bash']);
  expect(s.cut.sections).toEqual(['memory', 'gone']);
  expect(s.unmatched).toEqual({ sections: ['gone'], tools: ['WebSearch'] });
});

test('tools: append is the default, adds after a blank line, and is idempotent; replace replaces', async () => {
  const l = (await loadFolder(memfs({ [P + '/tools/Bash.md']: 'EXTRA', [P + '/tools/Read.md']: '---\nmode: replace\n---\nNEW' }), '/r', null))!;
  const once = describeTool(l, 'Bash', 'orig');
  expect(once).toBe('orig\n\nEXTRA');
  expect(describeTool(l, 'Bash', once)).toBe(once);
  expect(describeTool(l, 'Read', 'orig')).toBe('NEW');
  expect(describeTool(l, 'Grep', 'orig')).toBe('orig');
});

test('deferred: a file with only the key defers and leaves the text; the state lists it', async () => {
  const l = (await loadFolder(memfs({ [P + '/tools/Monitor.md']: '---\ndeferred: true\n---\n' }), '/r', null))!;
  expect(deferredOf(l, 'Monitor')).toBe(true);
  expect(deferredOf(l, 'Bash')).toBe(undefined);
  expect(describeTool(l, 'Monitor', 'orig')).toBe('orig');
  expect(stateOf(l, [], null).deferred).toEqual(['Monitor']);
  const bad = (await loadFolder(memfs({ [P + '/tools/M.md']: '---\ndeferred: maybe\n---\n' }), '/r', null))!;
  expect(bad.error).toContain('deferred must be true or false');
});

test('surface: replaces a base section of the same id in place, adds others after, merges cuts, applies tool text after base', async () => {
  const files = {
    [P + '/sections/10-a.md']: 'base a', [P + '/sections/20-b.md']: 'base b',
    [P + '/cut.json']: JSON.stringify({ sections: { memory: 'base' } }),
    [P + '/tools/Bash.md']: 'BASE',
    [P + '/surfaces/vs/sections/a.md']: 'surface a', [P + '/surfaces/vs/sections/c.md']: 'surface c',
    [P + '/surfaces/vs/cut.json']: JSON.stringify({ sections: { env: 'vs' }, tools: { WebSearch: 'vs' } }),
    [P + '/surfaces/vs/tools/Bash.md']: 'SURF',
  };
  const none = (await loadFolder(memfs(files), '/r', null))!;
  expect(none.sections.map((s) => s.text)).toEqual(['base a', 'base b']);
  const l = (await loadFolder(memfs(files), '/r', 'vs'))!;
  expect(l.sections.map((s) => [s.id, s.text])).toEqual([['a', 'surface a'], ['b', 'base b'], ['c', 'surface c']]);
  expect(Object.keys(l.cut.sections)).toEqual(['memory', 'env']);
  expect(Object.keys(l.cut.tools)).toEqual(['WebSearch']);
  expect(describeTool(l, 'Bash', 'o')).toBe('o\n\nBASE\n\nSURF');
  expect(stateOf(l, [], null).surface).toBe('vs');
});

test('errors: a malformed cut.json, a bad mode or a bad surface name passes everything through and is recorded', async () => {
  for (const [files, surface, msg] of [
    [{ [P + '/cut.json']: '{nope', [P + '/sections/a.md']: 'A' }, null, 'cut.json: not valid JSON'],
    [{ [P + '/cut.json']: '{"sections":{"x":1}}' }, null, 'must map names to reason strings'],
    [{ [P + '/tools/Bash.md']: '---\nmode: sideways\n---\nx' }, null, 'mode must be append or replace'],
    [{ [P + '/sections/a.md']: 'A' }, '../x', 'not a plain name'],
  ] as [Record<string, string>, string | null, string][]) {
    const l = (await loadFolder(memfs(files), '/r', surface))!;
    expect(l.error).toContain(msg);
    expect(composeSections(l, native).sections).toEqual(native);
    expect(describeTool(l, 'Bash', 'orig')).toBe('orig');
    expect(stateOf(l, [], null).error).toContain(msg);
  }
});

test('frontmatter: only a leading block counts', () => {
  expect(frontmatter('a\n---\nmode: x\n---\n').meta).toEqual({});
  expect(frontmatter('---\nmode: replace\n---\nbody').meta.mode).toBe('replace');
});
