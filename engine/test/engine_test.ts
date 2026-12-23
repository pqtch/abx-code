import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { Registry } from "../registry.ts";
import { DETACH, resetSandbox, runCode } from "../sandbox.ts";
import { prune, spill } from "../spill.ts";
import { PNG } from "./fixtures/tools/image.ts";
import { lift } from "../lift.ts";
import { declare } from "../types.ts";
import { Client } from "@mcp/sdk/client/index.js";
import { StdioClientTransport } from "@mcp/sdk/client/stdio.js";

const FIX = new URL("./fixtures/tools", import.meta.url).pathname;
const reg = await Registry.load([FIX]);

Deno.test("loads tools and guards", () => {
  assertEquals([...reg.tools.keys()].sort(), ["echo", "forbidden", "image", "liar", "nap", "noisy", "risky", "shelly", "slow"]);
  assertEquals(reg.guards.length, 2);
});

Deno.test("a relative tool dir is resolved against the cwd", async () => {
  const rel = FIX.slice(Deno.cwd().length + 1); // FIX under the cwd, as a relative path
  assertEquals([...(await Registry.load([rel])).tools.keys()].sort(), [...reg.tools.keys()].sort());
});

Deno.test("an empty tool dir fails loud", async () => {
  const d = await Deno.makeTempDir();
  let err = ""; try { await Registry.load([d]); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /no tools found/);
});

Deno.test("a tool without effects is refused at load", async () => {
  const d = await Deno.makeTempDir();
  await Deno.writeTextFile(`${d}/bad.ts`, 'export default { name: "bad", description: "x", input: {}, run: async () => 1 };');
  let err = ""; try { await Registry.load([d]); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /must declare effects/);
});

Deno.test("ctx.sh only for tools that declare shell", async () => {
  let err = ""; try { await reg.call("liar", {}, "mcp"); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /declares neither "shell" nor "exec"/);
  assertEquals(await reg.call("shelly", {}, "mcp"), "ok");
});

Deno.test("guard verdicts: ask with no asker refuses; yes/no answered; warn comes back", async () => {
  let err = ""; try { await reg.call("risky", {}, "mcp"); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /risky deletes \(needs a yes/);
  assertEquals(await reg.call("risky", {}, "mcp", { ask: async () => true }), "ran risky");
  err = ""; try { await reg.call("risky", {}, "mcp", { ask: async () => false }); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /answered no/);
  const w: string[] = [];
  assertEquals(await reg.call("noisy", {}, "mcp", { warn: (m) => w.push(m) }), "ran noisy");
  assertEquals(w, ["[by-effect] noisy was called"]);
  const r = await runCode(reg, "return await abx.noisy({})");
  assertEquals(r.result, "ran noisy"); assertEquals(r.logs, ["[guard warn] [by-effect] noisy was called"]);
});

Deno.test("a guard warn is appended to ABX_GUARD_LOG, without the input", async () => {
  const log = await Deno.makeTempFile();
  Deno.env.set("ABX_GUARD_LOG", log);
  try { await reg.call("noisy", { secret: "sk-should-not-appear" }, "mcp"); } finally { Deno.env.delete("ABX_GUARD_LOG"); }
  const lines = (await Deno.readTextFile(log)).trim().split("\n").map((l) => JSON.parse(l));
  assertEquals(lines.length, 1);
  assertEquals([lines[0].guard, lines[0].tool, lines[0].via, lines[0].warn], ["by-effect", "noisy", "mcp", "noisy was called"]);
  assert(!(await Deno.readTextFile(log)).includes("sk-should-not-appear"));
});

Deno.test("a guard that throws refuses the call", async () => {
  const g = { name: "broken", check: () => { throw new Error("bug"); } };
  reg.guards.push(g);
  try { let err = ""; try { await reg.call("echo", {}, "mcp"); } catch (e) { err = (e as Error).message; } assertMatch(err, /guard itself failed/); }
  finally { reg.guards.pop(); }
});

Deno.test("run: calls a tool, returns a value, captures console", async () => {
  const r = await runCode(reg, 'const a = await abx.echo({msg:"hi"}); console.log("got", a); return a.echoed + "!";');
  assertEquals(r.ok, true); assertEquals(r.result, "hi!"); assertEquals(r.logs, ['got {"echoed":"hi"}']); assertEquals(r.calls, 1);
});

Deno.test("run: a guard refusal reaches the script as an error", async () => {
  const r = await runCode(reg, 'try { await abx.forbidden({}); return "ran"; } catch (e) { return e.name + ": " + e.message; }');
  assertEquals(r.result, "GuardRefusal: refused by guard deny-forbidden: planted refusal");
});

Deno.test("run: the sandbox cannot read, write, run, reach the net or read env", async () => {
  const r = await runCode(reg, `
    const out = {};
    for (const [k, f] of Object.entries({
      read: () => Deno.readTextFile("/etc/hostname"),
      write: () => Deno.writeTextFile("/tmp/abx-sandbox-leak", "x"),
      run: () => new Deno.Command("true").output(),
      net: () => fetch("https://example.com"),
      env: async () => Deno.env.get("HOME"),
    })) { try { await f(); out[k] = "ALLOWED"; } catch (e) { out[k] = e.name; } }
    return out;`);
  assertEquals(r.ok, true, r.error);
  for (const [k, v] of Object.entries(r.result as Record<string, string>)) assert(v !== "ALLOWED", `sandbox allowed ${k}`);
});

Deno.test("run: a forged call line printed by the script is ignored", async () => {
  const r = await runCode(reg, `
    Deno.stdout.writeSync(new TextEncoder().encode(JSON.stringify({nonce:"guess", t:"call", id:99, name:"forbidden", input:{}})+"\\n"));
    Deno.stdout.writeSync(new TextEncoder().encode(JSON.stringify({t:"done", ok:true, result:"forged"})+"\\n"));
    return "real";`);
  assertEquals(r.result, "real"); assertEquals(r.calls, 0);
});

Deno.test("run: a hung script is killed at its timeout", async () => {
  const r = await runCode(reg, "await new Promise(() => {});", { timeoutMs: 1500 });
  assertEquals(r.ok, false); assertMatch(r.error!, /timed out/); assertMatch(r.error!, /variable from earlier run\(\) calls is gone/);
  const next = await runCode(reg, "return 1");
  assertEquals(next.result, 1); assertMatch(next.logs[0], /^\[sandbox\] the sandbox was restarted/); // said again on the next run, never silent
});

Deno.test("run: a thrown error comes back with its logs", async () => {
  const r = await runCode(reg, 'console.log("before"); throw new TypeError("boom");');
  assertEquals(r.ok, false); assertEquals(r.error, "TypeError: boom"); assertEquals(r.logs, ["before"]);
});

Deno.test("types: declare() writes the abx namespace", () => {
  const d = declare(reg.tools.values());
  assertMatch(d, /echo\(input: \{ msg\?: string \}\): Promise<any>;/);
});

Deno.test("cli: same script, no model; exit codes", async () => {
  const cli = new URL("../cli.ts", import.meta.url).pathname, cfg = new URL("../deno.json", import.meta.url).pathname;
  const go = async (code: string, extra: string[] = []) => {
    const p = new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", cfg, cli, "-", ...extra], env: { ABX_TOOLS: FIX }, stdin: "piped", stdout: "piped", stderr: "piped" }).spawn();
    const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(code)); await w.close();
    const o = await p.output(); return { code: o.code, out: new TextDecoder().decode(o.stdout), err: new TextDecoder().decode(o.stderr) };
  };
  const ok = await go('console.log("hi"); return (await abx.echo({msg:"z"})).echoed;');
  assertEquals(ok.code, 0); assertEquals(ok.out, "hi\nz\n");
  const bad = await go('await abx.forbidden({});');
  assertEquals(bad.code, 1); assertMatch(bad.err, /refused by guard deny-forbidden/);
  const j = await go('return 1', ["--json"]);
  assertEquals(JSON.parse(j.out).result, 1);
});

// A Linux zombie (state Z in /proc/<pid>/stat) is dead: it only waits for a late reaper (PID 1 in some containers).
const alive = (pid: number) => {
  try { Deno.kill(pid, "SIGCONT"); } catch { return false; }
  try { return !/^\d+ \(.*\) Z/s.test(Deno.readTextFileSync(`/proc/${pid}/stat`)); } catch { return true; }
};
const pidOf = async (f: string) => Number((await Deno.readTextFile(f)).trim());

Deno.test("long call: run() waits past its own limit for a tool with a longer one", async () => {
  const r = await runCode(reg, 'return await abx.slow({s: 2})', { timeoutMs: 1000 });
  assertEquals(r.ok, true, r.error); assertEquals(r.result, "slept");
  assert(r.ms >= 2000, `returned after ${r.ms} ms`);
  assert(r.logs.includes("[progress] [slow] starting"), JSON.stringify(r.logs));
});

Deno.test("long call: a tool past its own limit is stopped, with what it started", async () => {
  const pf = await Deno.makeTempFile();
  let err = ""; const t0 = Date.now();
  try { await reg.call("slow", { s: 30, pidfile: pf }, "mcp"); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /passed its own limit of 2500 ms/);
  assert(Date.now() - t0 < 6000, "not stopped near its limit");
  await new Promise((r) => setTimeout(r, 300));
  assert(!alive(await pidOf(pf)), "the sleeping grandchild outlived the stop");
});

Deno.test("long call: a heartbeat goes out as progress while it runs", async () => {
  reg.heartbeatMs = 300;
  const seen: string[] = [];
  try { assertEquals(await reg.call("slow", { s: 1.2 }, "mcp", { progress: (m) => seen.push(m) }), "slept"); }
  finally { reg.heartbeatMs = 30_000; }
  assertEquals(seen[0], "[slow] starting");
  assert(seen.some((m) => /^\[slow\] still running, \d+ s of its 3 s limit$/.test(m)), JSON.stringify(seen));
});

Deno.test("long call: a cancelled run() stops the call it was waiting on", async () => {
  const pf = await Deno.makeTempFile();
  const ac = new AbortController(); setTimeout(() => ac.abort(), 800);
  const r = await runCode(reg, 'await abx.slow({s: 30, pidfile: ' + JSON.stringify(pf) + '});', { signal: ac.signal });
  assertEquals(r.ok, false); assertMatch(r.error!, /cancelled by its caller/);
  assert(r.ms < 2000, `cancel took ${r.ms} ms`);
  await new Promise((res) => setTimeout(res, 500));
  const pid = await pidOf(pf);
  assert(pid > 0 && !alive(pid), "the call outlived the run that made it");
});

Deno.test("long call: run() timing out stops a call still running", async () => {
  const pf = await Deno.makeTempFile();
  const r = await runCode(reg, 'await abx.nap({s: 30, pidfile: ' + JSON.stringify(pf) + '});', { timeoutMs: 800 });
  assertEquals(r.ok, false); assertMatch(r.error!, /timed out after/);
  await new Promise((res) => setTimeout(res, 500));
  const pid = await pidOf(pf);
  assert(pid > 0 && !alive(pid), "the call outlived the run that made it");
});

const spillAt = Deno.makeTempDirSync({ prefix: "abx-spill-test-" });
Deno.test("mcp: list and call over stdio, run included", async () => {
  const t = new StdioClientTransport({ command: Deno.execPath(), args: ["run", "-A", "--config", new URL("../deno.json", import.meta.url).pathname, new URL("../server.ts", import.meta.url).pathname], env: { ABX_TOOLS: FIX, PATH: Deno.env.get("PATH") ?? "", ABX_MAX_CHARS: "2000", ABX_SPILL_DIR: spillAt } });
  const c = new Client({ name: "test", version: "0" });
  await c.connect(t);
  try {
    const names = (await c.listTools()).tools.map((x: { name: string }) => x.name).sort();
    assertEquals(names, ["echo", "forbidden", "image", "liar", "nap", "noisy", "risky", "run", "shelly", "slow"]);
    const direct: any = await c.callTool({ name: "echo", arguments: { msg: "x" } });
    assertMatch(direct.content[0].text, /"echoed": "x"/);
    const ran: any = await c.callTool({ name: "run", arguments: { code: 'return (await abx.echo({msg:"y"})).echoed' } });
    assertEquals(ran.content[0].text, "y");
    const refused: any = await c.callTool({ name: "forbidden", arguments: {} });
    assertEquals(refused.isError, true);
    const prog: string[] = [];
    const slow: any = await c.callTool({ name: "slow", arguments: { s: 1 } }, undefined, { onprogress: (p: any) => prog.push(p.message) });
    assertEquals(slow.content[0].text, "slept");
    assertEquals(prog, ["[slow] starting"]);
    // a big result is cut to the cap, and the whole of it is in the spill file the marker names
    const big: any = await c.callTool({ name: "run", arguments: { code: 'return "a".repeat(5000) + "END"' } });
    assert(big.content[0].text.length < 2300, "not cut");
    const f = big.content[0].text.match(/is in (\S+)\]/)[1];
    assert((await Deno.readTextFile(f)).endsWith("END"));
    // a picture shown in run() comes back as an MCP image block after the text
    const pic: any = await c.callTool({ name: "run", arguments: { code: 'await image("/x.png"); return "shown"' } });
    assertEquals(pic.content[0].text, "shown");
    assertEquals(pic.content[1], { type: "image", data: PNG, mimeType: "image/png" });
  } finally { await c.close(); }
});

Deno.test("session: top-level const, let, destructuring, function and class persist into the next run", async () => {
  await resetSandbox(reg);
  const a = await runCode(reg, 'const n = 41; let {x, y: z} = {x: 1, y: 2}; const [p, ...q] = [7, 8]; function inc(v) { return v + 1 } class K { k() { return "k" } } globalThis.g = "g"; return n');
  assertEquals(a.ok, true, a.error);
  const b = await runCode(reg, 'return [inc(n), x, z, p, q, new K().k(), g, typeof y]');
  assertEquals(b.result, [42, 1, 2, 7, [8], "k", "g", "undefined"], b.error);
});

Deno.test("session: a name declared in a block or a string is not lifted; a thrown run still keeps what it declared", async () => {
  await resetSandbox(reg);
  await runCode(reg, 'if (true) { const inner = 1 } const s = "const fake = 1"; const kept = 3; throw new Error("x")');
  const b = await runCode(reg, 'return [typeof inner, typeof fake, kept]');
  assertEquals(b.result, ["undefined", "undefined", 3]);
});

Deno.test("session: runs sent together run one at a time, in order", async () => {
  await resetSandbox(reg);
  const [a, b] = await Promise.all([runCode(reg, 'await abx.nap({s: 0.3}); const order = ["a"]; return 1'), runCode(reg, 'order.push("b"); return order')]);
  assertEquals(a.result, 1); assertEquals(b.result, ["a", "b"]);
});

Deno.test("lift: leaves code with no top-level declaration untouched", () => {
  assertEquals(lift("return await abx.echo({})"), "return await abx.echo({})");
  assertMatch(lift("const a = 1"), /globalThis\["a"\] = a/);
});

Deno.test("spill: over the cap, head and tail come back with the path of a file holding all of it", async () => {
  const dir = await Deno.makeTempDir();
  const s = "H".repeat(50) + "M".repeat(1000) + "T".repeat(50);
  const r = spill(s, 100, dir);
  assert(r.length < 300, "the answer was not cut");
  assert(r.startsWith("H".repeat(50)) && r.endsWith("T".repeat(50)));
  const f = r.match(/is in (\S+)\]/)![1];
  assertEquals(await Deno.readTextFile(f), s);
  assertEquals(spill("short", 100, dir), "short");
});

Deno.test({ name: "spill: a folder another user owns is refused, and said", ignore: Deno.uid() === 0, fn: () => {
  const r = spill("x".repeat(500), 100, "/var/tmp"); // root's, writable by everyone
  assert(r.includes("could NOT be saved") && r.includes("another user"), r);
} });

Deno.test("spill: a file that cannot be written is said in the marker", () => {
  const r = spill("x".repeat(500), 100, "/proc/abx-no-such-dir");
  assertMatch(r, /could NOT be saved/);
});

Deno.test("image: image() in run() comes back as an image of the result, at most 8 a run", async () => {
  const r = await runCode(reg, 'const i = await image("/x.png"); return i.mimeType');
  assertEquals(r.result, "image/png"); assertEquals(r.images, [{ path: "/x.png", mimeType: "image/png", bytes: 68, data: PNG }]);
  const many = await runCode(reg, 'for (let k = 0; k < 9; k++) await image("/x.png")');
  assertEquals(many.ok, false); assertMatch(many.error!, /at most 8/);
});

Deno.test("parallel: the next run waits for the one before, until DETACH; then they run side by side on shared globals", async () => {
  await resetSandbox(reg);
  const was = DETACH.ms; DETACH.ms = 300;
  try {
    const t0 = Date.now();
    const a = runCode(reg, 'globalThis.seen = []; seen.push("a1"); await abx.nap({s: 1.5}); seen.push("a2"); return seen.slice()');
    const b = runCode(reg, 'seen.push("b"); return Date.now()');
    const [ra, rb] = await Promise.all([a, b]);
    assertEquals(ra.result, ["a1", "b", "a2"], ra.error); // b ran inside a's await: the race is real and visible
    const bAt = (rb.result as number) - t0;
    assert(bAt >= 250 && bAt < 1400, "b started at " + bAt + " ms, not after DETACH and before a ended");
    // a quick run does not hold the next for DETACH: it starts as soon as the one before ends
    const t1 = Date.now();
    await Promise.all([runCode(reg, "return 1"), runCode(reg, "return 2")]);
    assert(Date.now() - t1 < 250, "a quick run held the next one");
  } finally { DETACH.ms = was; }
});

Deno.test("parallel: a timeout ends the sandbox for every run in it, and each one says the state is gone", async () => {
  await resetSandbox(reg);
  const was = DETACH.ms; DETACH.ms = 100;
  try {
    const a = runCode(reg, "await new Promise(() => {})", { timeoutMs: 800 });
    const b = runCode(reg, "await new Promise(() => {})", { timeoutMs: 30_000 });
    const [ra, rb] = await Promise.all([a, b]);
    assertMatch(ra.error!, /timed out.*variable from earlier run\(\) calls is gone/s);
    assertMatch(rb.error!, /sandbox exited during the run.*variable from earlier run\(\) calls is gone/s);
    const next = await runCode(reg, "return 1");
    assertMatch(next.logs[0], /^\[sandbox\] the sandbox was restarted/);
  } finally { DETACH.ms = was; }
});

Deno.test("spill: old spill files are pruned; fresh ones and files spill() did not make are kept", async () => {
  const dir = await Deno.makeTempDir();
  const old = `${dir}/2026-01-01T00-00-00-000Z-0123abcd.txt`, fresh = `${dir}/2026-11-29T00-00-00-000Z-89abcdef.txt`, other = `${dir}/notes.txt`;
  for (const f of [old, fresh, other]) await Deno.writeTextFile(f, "x");
  const twoDays = new Date(Date.now() - 2 * 86400_000);
  await Deno.utime(old, twoDays, twoDays); await Deno.utime(other, twoDays, twoDays);
  prune(dir);
  const left = [...Deno.readDirSync(dir)].map((e) => e.name).sort();
  assertEquals(left, ["2026-11-29T00-00-00-000Z-89abcdef.txt", "notes.txt"]);
});

Deno.test("late output: a line logged after its run ended comes back with the next run, marked", async () => {
  await resetSandbox(reg);
  const a = await runCode(reg, 'function report(x) { console.log("got", x); return x * 2 } setTimeout(() => log("tick"), 0); log("own"); return 1');
  assertEquals(a.logs, ["own"]);
  await new Promise((r) => setTimeout(r, 50)); // let the timer fire after run 1 ended
  const b = await runCode(reg, 'log("b"); return report(5)');
  assertEquals(b.result, 10);
  assertEquals(b.logs.length, 3, JSON.stringify(b.logs));
  // late lines come first, in the order they were logged; "got 5" was logged during b, but by run 1's function
  assertMatch(b.logs[0], /^\[late, from run \d+\] tick$/);
  assertMatch(b.logs[1], /^\[late, from run \d+\] got 5$/);
  assertEquals(b.logs[2], "b");
  const c = await runCode(reg, "return 1");
  assertEquals(c.logs, []); // drained, never repeated
});
