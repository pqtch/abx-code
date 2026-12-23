// prompt: applies the workspace's .abx/prompt/ folder (see folder.ts for the layout and README.md). Inert when the
// folder does not exist. The folder is read once per load and cached, so every request carries the same text and the
// prompt cache holds. Cuts: native sections are dropped from prompt.compose's list (the one list that names every
// section id, so a cut id that matches nothing can be seen; prompt.section hooks only see sections the engine
// computes, and cannot report a rename); tools leave the pool at tool.list; an attachment type answers {text:null}.
import type { Register } from 'claude-code';
import { loadFolder, composeSections, describeTool, deferredOf, stateOf, type Fs, type Loaded } from './folder';

type Ctx = { root: string; loaded: Loaded };

// One module, one session: the folder is read once (the cache), and what the state file last held.
// The mod's loader reads `$` only through top-level functions, so these are functions, not closures in register.
let ctx: Promise<Ctx | null> | undefined;
let nativeSections: string[] = [];
let nativeTools: string[] | null = null;
let written = '';

// deno-lint-ignore no-explicit-any
async function readFolder($: any): Promise<Ctx | null> {
  const root = (await $.env.get('CLAUDE_PROJECT_DIR')) || (await $.session.root());
  const surface = (await $.env.get('ABX_SURFACE')) || null;
  const fs: Fs = { list: (p) => $.fs.list(p), read: (p) => $.fs.read(p), exists: (p) => $.fs.exists(p) };
  const loaded = await loadFolder(fs, root, surface);
  return loaded ? { root, loaded } : null;
}

// deno-lint-ignore no-explicit-any
function load($: any): Promise<Ctx | null> {
  return (ctx ??= readFolder($));
}

// the loud part: what was applied, and which cut ids matched nothing, for the check to read
// deno-lint-ignore no-explicit-any
async function record($: any, c: Ctx): Promise<void> {
  const text = JSON.stringify(stateOf(c.loaded, nativeSections, nativeTools), null, 1) + '\n';
  if (text === written) return;
  try {
    await $.fs.write(`${c.root}/.abx/state/prompt/${await $.session.id()}.json`, text);
    written = text;
  } catch { /* an unwritable state file must not break the session */ }
}

export const register: Register = (on) => {
  on('prompt.compose', async ($, e, next) => {
    const r = await next(e);
    const c = await load($);
    if (!c) return r;
    nativeSections = r.sections.map((s) => s.id).filter((id) => !id.startsWith('prompt:'));
    const out = composeSections(c.loaded, r.sections);
    await record($, c);
    return { ...r, sections: out.sections };
  });

  on('tool.list', async ($, e, next) => {
    const r = await next(e);
    const c = await load($);
    if (!c || r.value === undefined) return r;
    // union over every loop's list: tool.list fires per loop (subagents, forks), and a later, smaller list must not
    // make a cut look unmatched
    nativeTools = [...new Set([...(nativeTools ?? []), ...r.value.map((t) => t.name)])];
    await record($, c);
    const cut = c.loaded.error ? {} : c.loaded.cut.tools;
    return Object.keys(cut).length ? { ...r, value: r.value.filter((t) => !(t.name in cut)) } : r;
  });

  on('tool.describe', async ($, e, next) => {
    const r = await next(e);
    const c = await load($);
    if (!c || typeof r.description !== 'string') return r;
    const description = describeTool(c.loaded, e.tool, r.description);
    const isDeferred = deferredOf(c.loaded, e.tool);
    if (description === r.description && isDeferred === undefined) return r;
    return { ...r, description, ...(isDeferred === undefined ? {} : { isDeferred }) };
  });

  on('prompt.attachment', async ($, e, next) => {
    const c = await load($);
    if (c && !c.loaded.error && (e as { type: string }).type in c.loaded.cut.attachments) return { text: null };
    return next(e);
  });
};
