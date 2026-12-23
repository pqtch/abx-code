// The sandbox child. Started with NO Deno permissions: it cannot read, write, run, reach the network or read env.
// Everything it does goes through abx.<tool>(), which asks the parent over stdio. Protocol lines carry a nonce, so
// text a script prints does not pass as a call by accident. It is not a secret from a hostile script, which shares
// this realm and can patch JSON.stringify to read it; a forged call gains nothing, since the parent runs every call
// through the same guards.
// One child serves a whole session, to match Claude Code's own Code Mode REPL: scripts share one global scope, so
// what one run() defines the next can read. Top-level const/let/var/function/class are lifted to globals by lift()
// (lift.ts); globalThis.x works too. The parent decides when a script starts (sandbox.ts: in order, the next when the
// one before ends or has run DETACH_MS); scripts that overlap run concurrently here and race on shared globals the
// way any two async functions do (each await is a point where the other may run).
// Per run: abx, console, log, sh, file, write, edit, image are passed to the script as parameters, so its calls and
// lines are its own. A line logged after its run ended (a function defined by an earlier run, a timer) is late output,
// as in Claude Code's REPL: it comes back at the top of the next run that ends, marked "[late, from run N]".
import { lift } from "./lift.ts";
const enc = new TextEncoder();
const reader = Deno.stdin.readable.pipeThrough(new TextDecoderStream()).getReader();
let buf = "";
async function line(): Promise<string> {
  while (!buf.includes("\n")) { const { value, done } = await reader.read(); if (done) throw new Error("parent closed"); buf += value; }
  const i = buf.indexOf("\n"); const l = buf.slice(0, i); buf = buf.slice(i + 1); return l;
}
const out = (o: unknown) => Deno.stdout.writeSync(enc.encode(JSON.stringify(o) + "\n"));

const start = JSON.parse(await line()) as { nonce: string; tools: string[] };
const { nonce } = start;
const waiting = new Map<number, (m: any) => void>();
let next = 0;
/** Lines logged after their run ended, waiting for the next run that ends. */
const late: string[] = [];

const fmt = (a: unknown[]) => a.map((x) => typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })()).join(" ");
/** The first n chars of a value (default 200), with a marker when it cuts. Pure; no call. */
const preview = (v: unknown, n = 200) => { const s = typeof v === "string" ? v : fmt([v]); return s.length <= n ? s : s.slice(0, n) + " … [" + (s.length - n) + " more chars]"; };
const MAX_IMAGES = 8;

function scope(run: number) {
  const logs: string[] = [];
  const st = { ended: false };
  const emit = (s: string) => { if (st.ended || run < 0) late.push((run < 0 ? "[late, outside any run] " : "[late, from run " + run + "] ") + s); else logs.push(s); };
  const images: { data: string; mimeType: string; path: string }[] = [];
  const call = (name: string, input: unknown = {}) => new Promise((res, rej) => {
    const id = next++;
    waiting.set(id, (m) => { waiting.delete(id); m.ok ? res(m.value) : rej(Object.assign(new Error(m.error), { name: m.errName ?? "Error" })); });
    out({ nonce, t: "call", run, id, name, input });
  });
  const abx: Record<string, (input?: unknown) => Promise<unknown>> = {};
  for (const name of start.tools) abx[name] = (input = {}) => call(name, input);
  const need = (n: string) => { if (!abx[n]) throw new Error("no " + n + " tool is loaded"); return abx[n]; };
  const con = { log: (...a: unknown[]) => emit(fmt(a)), error: (...a: unknown[]) => emit("[error] " + fmt(a)), warn: (...a: unknown[]) => emit("[warn] " + fmt(a)), info: (...a: unknown[]) => emit(fmt(a)) };
  // Sugar over abx.* tools, shaped like Claude Code's REPL globals. Each is one tool call, so every guard sees it.
  const helpers = {
    sh: (cmd: string | TemplateStringsArray, ...v: unknown[]) =>
      need("sh")({ command: typeof cmd === "string" ? cmd : cmd.reduce((a, s, i) => a + s + (i < v.length ? String(v[i]) : ""), "") }),
    file: (path: string) => ({
      text: () => need("cat")({ path }).then((r: any) => r.text),
      lines: () => need("cat")({ path }).then((r: any) => r.text.split("\n")),
      json: () => need("cat")({ path }).then((r: any) => JSON.parse(r.text)),
      slice: (offset = 1, limit?: number) => need("cat")({ path, offset, limit }).then((r: any) => r.text),
    }),
    write: (path: string, content: string) => need("write")({ path, content }),
    edit: (path: string, old: string, nu: string) => need("edit")({ file: path, blocks: "@@ old\n" + old + "\n@@ new\n" + nu + "\n" }),
    /** Show a picture: it comes back with this run's result as an image block (at most 8 a run). */
    image: async (path: string) => {
      if (images.length >= MAX_IMAGES) throw new Error("image: at most " + MAX_IMAGES + " pictures a run");
      const r: any = await need("image")({ path });
      images.push(r);
      return { path: r.path, mimeType: r.mimeType, bytes: r.bytes };
    },
    preview,
  };
  return { logs, images, st, params: { abx, console: con, log: con.log, ...helpers } };
}

// Globals for code that runs outside any script (a timer, a function kept from an earlier run): lines are dropped.
Object.assign(globalThis, scope(-1).params);

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
async function runScript(m: { run: number; code: string }) {
  const s = scope(m.run);
  const names = Object.keys(s.params);
  try {
    const fn = new AsyncFunction(...names, lift(m.code));
    const result = await fn(...names.map((k) => (s.params as any)[k]));
    s.st.ended = true;
    out({ nonce, t: "done", run: m.run, ok: true, result: result === undefined ? null : result, logs: [...late.splice(0), ...s.logs], images: s.images });
  } catch (e) {
    s.st.ended = true;
    out({ nonce, t: "done", run: m.run, ok: false, error: e instanceof Error ? e.name + ": " + e.message : String(e), logs: [...late.splice(0), ...s.logs], images: s.images });
  }
}

for (;;) {
  let m; try { m = JSON.parse(await line()); } catch { Deno.exit(0); }
  if (m.nonce !== nonce) continue;
  if (m.t === "run") runScript(m); else waiting.get(m.id)?.(m);
}
