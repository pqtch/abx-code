// Runs code-mode scripts in one permissionless Deno child per registry (so one per MCP server, one per session) and
// serves their abx.<tool>() calls. Scripts share one global scope: what one run() defines, the next reads.
// When a script starts matches Claude Code's own REPL (measured 2026-11-29, two calls in one message): in the order
// sent; the next starts when the one before ends, or once it has run DETACH_MS (30 s there: 30005 ms measured), and
// then the two run side by side. A run that times out or is cancelled kills the child, so the state is gone for every
// run in it: each of them fails saying so, and the next run says so again as it starts a fresh child. A child that
// dies by itself is reported the same way.
import type { CallHooks, Registry } from "./registry.ts";

export interface RunResult { ok: boolean; result?: unknown; error?: string; logs: string[]; calls: number; ms: number; images?: { data: string; mimeType: string; path: string; bytes?: number }[] }

const RUNNER = new URL("./runner.ts", import.meta.url).pathname;
const LOST = "[sandbox] the sandbox was restarted, so every variable from earlier run() calls is gone";

type Msg = any;
class Child {
  proc!: Deno.ChildProcess;
  nonce = crypto.randomUUID();
  dead = false;
  stderr: Promise<string>;
  private w: WritableStreamDefaultWriter<Uint8Array>;
  /** the runs in progress, by run id: their line and exit handlers */
  runs = new Map<number, { line: (m: Msg) => void; exit: () => void }>();
  constructor(public reg: Registry, deno: string) {
    this.proc = new Deno.Command(deno, {
      // no --allow-* flags: the child has no permissions at all
      args: ["run", "--no-prompt", "--quiet", "--no-config", "--no-remote", "--no-npm", RUNNER],
      stdin: "piped", stdout: "piped", stderr: "piped", clearEnv: true, env: { NO_COLOR: "1" },
    }).spawn();
    this.w = this.proc.stdin.getWriter();
    this.stderr = new Response(this.proc.stderr).text();
    this.send({ nonce: this.nonce, tools: [...reg.tools.keys()] });
    (async () => {
      const reader = this.proc!.stdout.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const l = buf.slice(0, i); buf = buf.slice(i + 1);
            let m: Msg; try { m = JSON.parse(l); } catch { continue; }
            if (m?.nonce !== this.nonce) continue; // not ours: printed by the script itself
            this.runs.get(m.run)?.line(m);
          }
        }
      } catch { /* killed */ }
      this.dead = true;
      for (const r of [...this.runs.values()]) r.exit();
    })();
  }
  send(o: unknown) { if (!this.dead) this.w.write(new TextEncoder().encode(JSON.stringify(o) + "\n")).catch(() => {}); }
  async kill() {
    this.dead = true;
    try { this.proc.kill("SIGKILL"); } catch { /* gone */ }
    try { await this.w.close(); } catch { /* closed */ }
    await this.proc.status;
  }
}

/** One sandbox per registry, reused across runs. */
const sessions = new WeakMap<Registry, { child?: Child; lost: boolean; queue: Promise<unknown>; runs: number }>();
/** How long a script runs before the next one may start beside it. */
export const DETACH = { ms: 30_000 };

/** Ends a registry's sandbox (its state with it). The next run starts fresh, and does not report it as lost. */
export async function resetSandbox(reg: Registry) { const s = sessions.get(reg); if (s?.child) { const c = s.child; s.child = undefined; await c.kill(); } }

/** timeoutMs (default 60 s) bounds the script; a call to a tool with its own timeoutMs moves the deadline to at least
 *  that call's limit (plus a grace), so a long tool can finish. A run that ends or times out stops its pending calls. */
export function runCode(reg: Registry, code: string, opts: { timeoutMs?: number; deno?: string; ask?: CallHooks["ask"]; progress?: CallHooks["progress"]; signal?: AbortSignal } = {}): Promise<RunResult> {
  let s = sessions.get(reg);
  if (!s) { s = { lost: false, queue: Promise.resolve(), runs: 0 }; sessions.set(reg, s); }
  const ss = s;
  let started!: () => void;
  const begun = new Promise<void>((r) => (started = r));
  const p = ss.queue.then(() => { started(); return runOne(reg, ss, code, opts); });
  // the next script waits for this one to end, or to have run DETACH.ms
  ss.queue = Promise.race([p.catch(() => {}), begun.then(() => new Promise<void>((r) => setTimeout(r, DETACH.ms)))]);
  return p;
}

async function runOne(reg: Registry, s: { child?: Child; lost: boolean; runs: number }, code: string, opts: Parameters<typeof runCode>[2] & {}): Promise<RunResult> {
  const t0 = Date.now();
  const notes: string[] = [];
  if (s.child?.dead) { s.child = undefined; s.lost = true; }
  if (!s.child) {
    if (s.lost) notes.push(LOST + " (the last one timed out, was cancelled or died).");
    s.lost = false;
    s.child = new Child(reg, opts.deno ?? Deno.execPath());
  }
  const child = s.child;
  const run = ++s.runs;

  let calls = 0;
  const warnings: string[] = [];
  const progressed: string[] = [];
  const stopCalls = new AbortController();
  const onOuterAbort = () => stopCalls.abort();
  opts.signal?.addEventListener("abort", onOuterAbort, { once: true });
  const hooks: CallHooks = {
    ask: opts.ask, warn: (m) => warnings.push("[guard warn] " + m), signal: stopCalls.signal,
    progress: (m) => { progressed.push("[progress] " + m); opts.progress?.(m); },
  };
  const tail = () => [...progressed, ...warnings];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  let deadline = t0 + timeoutMs;
  const extend = (ms: number) => { deadline = Math.max(deadline, Date.now() + ms); };

  const r = await new Promise<RunResult>((res) => {
    let settled = false;
    const fail = async (why: string) => {
      if (settled) return; settled = true;
      child.runs.delete(run);
      if (s.child === child) { s.child = undefined; s.lost = true; }
      await child.kill();
      const err = (await child.stderr).trim();
      res({ ok: false, error: why + ". " + LOST + "." + (err ? " stderr: " + err.slice(0, 2000) : ""), logs: [...notes, ...tail()], calls, ms: Date.now() - t0 });
    };
    const fire = () => {
      const left = deadline - Date.now();
      if (left > 0 && !opts.signal?.aborted) { timer = setTimeout(fire, left); return; }
      fail(opts.signal?.aborted ? "cancelled by its caller" : "timed out after " + (Date.now() - t0) + " ms" + (deadline > t0 + timeoutMs ? " (its limit, " + timeoutMs + " ms, was extended for a long tool call)" : ""));
    };
    timer = setTimeout(fire, timeoutMs);
    opts.signal?.addEventListener("abort", () => { clearTimeout(timer); fire(); }, { once: true });
    child.runs.set(run, { exit: () => fail("the sandbox exited during the run (a timeout or cancel of a run beside it, or a crash, ends it for every run)"), line: (m) => {
      if (m.t === "call") {
        calls++;
        const lim = reg.tools.get(m.name)?.timeoutMs;
        if (lim) extend(lim + 5_000);
        reg.call(m.name, m.input, "run", hooks).then(
          (value) => child.send({ nonce: child.nonce, id: m.id, ok: true, value: value === undefined ? null : value }),
          (e) => child.send({ nonce: child.nonce, id: m.id, ok: false, error: e?.message ?? String(e), errName: e?.name }),
        ).catch(() => {});
      } else if (m.t === "done") {
        settled = true; child.runs.delete(run);
        res({ ok: m.ok, result: m.result, error: m.error, logs: [...notes, ...(m.logs ?? []), ...tail()], calls, ms: Date.now() - t0, ...(m.images?.length ? { images: m.images } : {}) });
      }
    } });
    child.send({ nonce: child.nonce, t: "run", run, code });
  });
  clearTimeout(timer);
  child.runs.delete(run);
  stopCalls.abort(); // a call the script left pending (or one still running at the timeout) is stopped with the run
  opts.signal?.removeEventListener("abort", onOuterAbort);
  return r;
}
