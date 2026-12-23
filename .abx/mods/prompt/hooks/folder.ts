// folder: reads a workspace's .abx/prompt/ folder into one plain object, and applies it to the engine's own lists.
// Pure functions over a small Fs, so the unit tests need no engine. register.ts supplies the real Fs ($.fs).
//
// Layout (all optional): sections/<NN->id>.md, cut.json, tools/<Tool>.md, surfaces/<name>/{the same three}.
// A surface layers over the base: its section with a base id replaces that one in place, its other sections come
// after the base ones, its cuts merge (its reason wins), its tool texts apply after the base's.

export type Fs = {
  list(path: string): Promise<{ name: string; kind: string }[]>;
  read(path: string): Promise<string>;
  exists(path: string): Promise<boolean>;
};
export type Section = { id: string; text: string };
export type Cut = { sections: Record<string, string>; tools: Record<string, string>; attachments: Record<string, string> };
export type ToolText = { tool: string; mode: 'append' | 'replace'; body: string; deferred?: boolean };
export type Loaded = { surface: string | null; sections: Section[]; cut: Cut; tools: ToolText[]; error?: string };

export const CUT_KEYS = ['sections', 'tools', 'attachments'] as const;

/** Splits a leading `---\n...\n---` block (flat `key: value` lines) from the body. */
export function frontmatter(text: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { meta: {}, body: text.trim() };
  const meta: Record<string, string> = {};
  for (const line of (m[1] ?? '').split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (kv) meta[kv[1]!] = kv[2]!.replace(/^["']|["']$/g, '');
  }
  return { meta, body: text.slice(m[0].length).trim() };
}

/** The section id of a file name: no `.md`, no leading `NN-`. */
export const sectionId = (file: string) => file.replace(/\.md$/, '').replace(/^\d+-/, '');

const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const emptyCut = (): Cut => ({ sections: {}, tools: {}, attachments: {} });

async function files(fs: Fs, dir: string): Promise<string[]> {
  if (!(await fs.exists(dir))) return [];
  return (await fs.list(dir)).filter((e) => e.kind === 'file' && e.name.endsWith('.md')).sort(byName).map((e) => e.name);
}

async function readCut(fs: Fs, path: string): Promise<Cut> {
  const cut = emptyCut();
  if (!(await fs.exists(path))) return cut;
  let j: unknown;
  try { j = JSON.parse(await fs.read(path)); } catch (e) { throw new Error(`cut.json: not valid JSON (${(e as Error).message})`); }
  if (typeof j !== 'object' || j === null || Array.isArray(j)) throw new Error('cut.json: must be an object');
  for (const k of CUT_KEYS) {
    const v = (j as Record<string, unknown>)[k];
    if (v === undefined) continue;
    if (typeof v !== 'object' || v === null || Array.isArray(v) || Object.values(v).some((r) => typeof r !== 'string'))
      throw new Error(`cut.json: "${k}" must map names to reason strings`);
    cut[k] = { ...(v as Record<string, string>) };
  }
  return cut;
}

type Layer = { sections: Section[]; cut: Cut; tools: ToolText[] };

async function readLayer(fs: Fs, dir: string): Promise<Layer> {
  const sections = new Map<string, Section>();
  for (const f of await files(fs, `${dir}/sections`)) {
    const { body } = frontmatter(await fs.read(`${dir}/sections/${f}`));
    if (body) sections.set(sectionId(f), { id: sectionId(f), text: body });
  }
  const tools: ToolText[] = [];
  for (const f of await files(fs, `${dir}/tools`)) {
    const { meta, body } = frontmatter(await fs.read(`${dir}/tools/${f}`));
    const mode = meta.mode ?? 'append';
    if (mode !== 'append' && mode !== 'replace') throw new Error(`tools/${f}: mode must be append or replace, not "${mode}"`);
    const d = meta.deferred;
    if (d !== undefined && d !== 'true' && d !== 'false') throw new Error(`tools/${f}: deferred must be true or false, not "${d}"`);
    // a file with only `deferred:` defers the tool and leaves its text alone
    if (body || d !== undefined) tools.push({ tool: f.replace(/\.md$/, ''), mode, body, ...(d === undefined ? {} : { deferred: d === 'true' }) });
  }
  return { sections: [...sections.values()], cut: await readCut(fs, `${dir}/cut.json`), tools };
}

/** null when `<root>/.abx/prompt` does not exist (the mod is inert); else the folder, or `error` when it cannot be read. */
export async function loadFolder(fs: Fs, root: string, surface: string | null): Promise<Loaded | null> {
  const base = `${root}/.abx/prompt`;
  try {
    if (!(await fs.exists(base))) return null;
  } catch {
    return null;
  }
  const out: Loaded = { surface, sections: [], cut: emptyCut(), tools: [] };
  try {
    if (surface !== null && !/^[A-Za-z0-9_-]+$/.test(surface)) throw new Error(`ABX_SURFACE "${surface}" is not a plain name`);
    const layers = [await readLayer(fs, base)];
    if (surface !== null && (await fs.exists(`${base}/surfaces/${surface}`))) layers.push(await readLayer(fs, `${base}/surfaces/${surface}`));
    for (const l of layers) {
      for (const s of l.sections) {
        const i = out.sections.findIndex((x) => x.id === s.id);
        if (i >= 0) out.sections[i] = s; else out.sections.push(s);
      }
      for (const k of CUT_KEYS) Object.assign(out.cut[k], l.cut[k]);
      out.tools.push(...l.tools);
    }
  } catch (e) {
    return { surface, sections: [], cut: emptyCut(), tools: [], error: (e as Error).message };
  }
  return out;
}

export type ComposeSection = { id: string; text: string; scope: 'shared' | 'session' };

/** The native list without the cut sections, then ours (scope session) at the end. Re-running on its own output changes nothing. */
export function composeSections(l: Loaded, native: readonly ComposeSection[]): { sections: ComposeSection[]; unmatched: string[] } {
  if (l.error) return { sections: [...native], unmatched: [] };
  const ours = new Set(l.sections.map((s) => `prompt:${s.id}`));
  const cut = Object.keys(l.cut.sections);
  const ids = new Set(native.map((s) => s.id));
  const kept = native.filter((s) => !(s.id in l.cut.sections) && !ours.has(s.id));
  const added = l.sections.map((s) => ({ id: `prompt:${s.id}`, text: s.text, scope: 'session' as const }));
  return { sections: [...kept, ...added], unmatched: cut.filter((c) => !ids.has(c)) };
}

/** The tool's description with the folder's texts applied in layer order; an appended text already present is not appended again. */
export function describeTool(l: Loaded, tool: string, description: string): string {
  if (l.error) return description;
  let d = description;
  for (const t of l.tools) {
    if (t.tool !== tool || !t.body) continue;
    if (t.mode === 'replace') d = t.body;
    else if (!d.includes(t.body)) d = `${d}\n\n${t.body}`;
  }
  return d;
}

/** The placement a tool text asks for (the last layer that says), or undefined to leave the engine's. */
export function deferredOf(l: Loaded, tool: string): boolean | undefined {
  if (l.error) return undefined;
  return l.tools.filter((t) => t.tool === tool && t.deferred !== undefined).at(-1)?.deferred;
}

export type State = {
  surface: string | null;
  added: { id: string; chars: number }[];
  cut: { sections: string[]; tools: string[]; attachments: string[] };
  tools: { tool: string; mode: string; chars: number; deferred?: boolean }[];
  deferred: string[];
  unmatched: { sections: string[]; tools: string[] };
  nativeSections: string[];
  error?: string;
};

export function stateOf(l: Loaded, nativeSections: readonly string[], nativeTools: readonly string[] | null): State {
  const s: State = {
    surface: l.surface,
    added: l.sections.map((x) => ({ id: `prompt:${x.id}`, chars: x.text.length })),
    cut: { sections: Object.keys(l.cut.sections), tools: Object.keys(l.cut.tools), attachments: Object.keys(l.cut.attachments) },
    tools: l.tools.map((t) => ({ tool: t.tool, mode: t.mode, chars: t.body.length, ...(t.deferred === undefined ? {} : { deferred: t.deferred }) })),
    deferred: [...new Set(l.tools.filter((t) => deferredOf(l, t.tool) === true).map((t) => t.tool))],
    unmatched: {
      sections: nativeSections.length ? Object.keys(l.cut.sections).filter((c) => !nativeSections.includes(c)) : [],
      tools: nativeTools ? Object.keys(l.cut.tools).filter((c) => !nativeTools.includes(c)) : [],
    },
    nativeSections: [...nativeSections],
  };
  if (l.error) s.error = l.error;
  return s;
}
