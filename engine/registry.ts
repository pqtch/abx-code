// Loads tools and guards from the directories in ABX_TOOLS (colon-separated), and makes calls through the guards.
import { EFFECTS, type Ctx, type Guard, type Tool } from "./tool.ts";

/** How the host answers a guard's ask, and where warnings go. Without ask, an ask is a refusal. */
export interface CallHooks {
  ask?(message: string): Promise<boolean>;
  warn?(message: string): void;
  /** Where a tool's progress lines go (an MCP progress notification, run()'s logs, stderr). */
  progress?(message: string): void;
  /** The caller giving up: aborting it stops the call and any command it runs. */
  signal?: AbortSignal;
}

/** Every guard warn is also appended to $ABX_GUARD_LOG (JSON lines: ts, guard, tool, via, warn; never the input),
 *  so a check that could not run reaches the person at boot, not only the model. A log that cannot be written is
 *  said on stderr, where the server's log keeps it. */
function logWarn(guard: string, tool: string, via: string, warn: string) {
  const path = Deno.env.get("ABX_GUARD_LOG");
  if (!path) return;
  try { Deno.writeTextFileSync(path, JSON.stringify({ ts: new Date().toISOString(), guard, tool, via, warn }) + "\n", { append: true, create: true }); }
  catch (e) { console.error(`abx: could not append to ABX_GUARD_LOG ${path}: ${(e as Error).message}`); }
}

export class GuardRefusal extends Error {
  constructor(public guard: string, reason: string) { super(`refused by guard ${guard}: ${reason}`); this.name = "GuardRefusal"; }
}

export class Registry {
  tools = new Map<string, Tool>();
  guards: Guard[] = [];

  static async load(dirs: string[]): Promise<Registry> {
    const r = new Registry();
    for (let dir of dirs) {
      // the file:// import URL below needs an absolute path, so a relative dir is resolved against the cwd
      if (!dir.startsWith("/")) dir = `${Deno.cwd()}/${dir}`;
      for await (const e of Deno.readDir(dir)) {
        if (e.isFile && e.name.endsWith(".ts") && !e.name.startsWith("_")) {
          const t: Tool = (await import(`file://${dir}/${e.name}`)).default;
          if (!t?.name || !/^[a-z][a-z0-9_]*$/.test(t.name)) throw new Error(`${dir}/${e.name}: bad or missing tool name`);
          if (!Array.isArray(t.effects) || t.effects.some((e) => !EFFECTS.includes(e)))
            throw new Error(`${dir}/${e.name}: tool ${t.name} must declare effects, a list from ${EFFECTS.join(", ")}`);
          if (r.tools.has(t.name)) throw new Error(`tool ${t.name} defined twice (${dir}/${e.name})`);
          r.tools.set(t.name, t);
        }
      }
      try {
        for await (const e of Deno.readDir(`${dir}/_guards`)) {
          if (e.isFile && e.name.endsWith(".ts")) r.guards.push((await import(`file://${dir}/_guards/${e.name}`)).default);
        }
      } catch (err) { if (!(err instanceof Deno.errors.NotFound)) throw err; }
    }
    if (r.tools.size === 0) throw new Error(`no tools found in ${dirs.join(", ")}`); // a registry that finds nothing fails loud
    return r;
  }

  async call(name: string, input: unknown, via: Ctx["via"], hooks: CallHooks = {}): Promise<unknown> {
    const t = this.tools.get(name);
    if (!t) throw new Error(`no tool named ${name}`);
    for (const g of this.guards) {
      let v;
      try { v = await g.check({ tool: name, input, via, effects: t.effects }); }
      catch (e) { throw new GuardRefusal(g.name, `the guard itself failed (${(e as Error)?.message ?? e}), so the call is refused`); }
      if (!v) continue;
      if (typeof v === "string") throw new GuardRefusal(g.name, v);
      if ("refuse" in v) throw new GuardRefusal(g.name, v.refuse);
      if ("warn" in v) { hooks.warn?.(`[${g.name}] ${v.warn}`); logWarn(g.name, name, via, v.warn); continue; }
      if ("ask" in v) {
        if (!hooks.ask) throw new GuardRefusal(g.name, `${v.ask} (needs a yes, and no one can be asked here)`);
        if (!(await hooks.ask(`${g.name}: ${v.ask}`))) throw new GuardRefusal(g.name, `${v.ask} (answered no)`);
        continue;
      }
      throw new GuardRefusal(g.name, `unknown verdict ${JSON.stringify(v)}`);
    }
    // The call's own signal: aborted at the tool's timeout, or when the caller gives up (hooks.signal).
    const ac = new AbortController();
    const onCallerAbort = () => ac.abort(hooks.signal?.reason);
    if (hooks.signal?.aborted) throw new Error(`call to ${name} cancelled before it started`);
    hooks.signal?.addEventListener("abort", onCallerAbort, { once: true });
    const progress = (m: string) => hooks.progress?.(`[${name}] ${m}`);
    const limit = t.timeoutMs;
    const t0 = Date.now();
    let beat: ReturnType<typeof setInterval> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    if (limit) beat = setInterval(() => progress(`still running, ${Math.round((Date.now() - t0) / 1000)} s of its ${Math.round(limit / 1000)} s limit`), this.heartbeatMs);
    try {
      const run = t.run(input ?? {}, { ...this.ctx(via, { ...hooks, signal: ac.signal }, t), progress });
      const stops: Promise<never>[] = [new Promise((_, rej) => ac.signal.addEventListener("abort", () => rej(ac.signal.reason instanceof ToolTimeout ? ac.signal.reason : new Error(`call to ${name} cancelled by its caller`)), { once: true }))];
      if (limit) timer = setTimeout(() => ac.abort(new ToolTimeout(name, limit)), limit);
      return await Promise.race([run, ...stops]);
    } finally {
      clearInterval(beat); clearTimeout(timer);
      hooks.signal?.removeEventListener("abort", onCallerAbort);
      if (!ac.signal.aborted) ac.abort(new Error("call finished")); // ends any ctx.sh the tool left running
    }
  }

  /** How often a tool with a timeout sends a heartbeat while it runs. */
  heartbeatMs = 30_000;

  /** ctx.sh is given only to a tool that declares "shell". This catches a wrong declaration; it is not a boundary,
   *  since a tool module runs in the server with its permissions. Model-written code is what the sandbox holds. */
  ctx(via: Ctx["via"], hooks: CallHooks = {}, tool?: Tool): Ctx {
    const mayShell = !tool || tool.effects.includes("shell") || tool.effects.includes("exec");
    const signal = hooks.signal ?? new AbortController().signal;
    return {
      via, signal,
      progress: (m) => hooks.progress?.(m),
      call: (n, i) => this.call(n, i, via, hooks),
      sh: async (cmd, opts = {}) => {
        if (!mayShell) throw new Error(`tool ${tool!.name} called ctx.sh but declares neither "shell" nor "exec"`);
        return await sh(cmd, { ...opts, signal });
      },
    };
  }
}

export class ToolTimeout extends Error {
  constructor(public tool: string, public ms: number) { super(`tool ${tool} passed its own limit of ${ms} ms and was stopped`); this.name = "ToolTimeout"; }
}

/** setsid, when this host has it: a command started through it leads its own process group, so a stop reaches what
 *  it started too (a script's children hold its output pipes open and would outlive a kill of the script alone). */
const SETSID = (() => {
  if (Deno.build.os !== "linux") return undefined;
  for (const p of ["/usr/bin/setsid", "/bin/setsid"]) { try { Deno.statSync(p); return p; } catch { /* next */ } }
})();
const GRACE_MS = 3_000;

/** One command, stopped with its process group (TERM, then KILL after a grace) when signal aborts or timeoutMs passes. */
export async function sh(cmd: string[], opts: { cwd?: string; stdin?: string; timeoutMs?: number; signal?: AbortSignal } = {}) {
  const argv = SETSID ? [SETSID, ...cmd] : cmd;
  const p = new Deno.Command(argv[0], { args: argv.slice(1), cwd: opts.cwd, stdin: opts.stdin === undefined ? "null" : "piped", stdout: "piped", stderr: "piped" }).spawn();
  let timedOut = false, stopped = false;
  const kill = (sig: Deno.Signal) => { try { SETSID ? Deno.kill(-p.pid, sig) : p.kill(sig); } catch { /* gone */ } };
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (stopped) return; stopped = true; timedOut = true;
    kill("SIGTERM");
    graceTimer = setTimeout(() => kill("SIGKILL"), GRACE_MS);
  };
  const timer = opts.timeoutMs ? setTimeout(stop, opts.timeoutMs) : undefined;
  if (opts.signal?.aborted) stop(); else opts.signal?.addEventListener("abort", stop, { once: true });
  try {
    if (opts.stdin !== undefined) { const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(opts.stdin)); await w.close(); }
    const outP = p.output();
    // After a stop, something that left the group could still hold the pipes open: give up on its output then.
    const o = await Promise.race([outP, new Promise<null>((res) => { const i = setInterval(() => { if (stopped) { clearInterval(i); setTimeout(() => res(null), GRACE_MS * 2); } }, 100); outP.finally(() => clearInterval(i)); })]);
    const dec = new TextDecoder();
    if (!o) return { code: -1, stdout: "", stderr: `${cmd[0]} was stopped but its output never closed`, timedOut };
    return { code: o.code, stdout: dec.decode(o.stdout), stderr: dec.decode(o.stderr), ...(timedOut ? { timedOut } : {}) };
  } finally {
    clearTimeout(timer); clearTimeout(graceTimer);
    opts.signal?.removeEventListener("abort", stop);
  }
}
