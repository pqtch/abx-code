// Run a code-mode script with no model: the same sandbox, tools and guards as run() over MCP.
// Usage: ABX_TOOLS=/dir[:/dir] deno run -A --config deno.json cli.ts <script.js | -> [--timeout ms] [--json]
// Exit: 0 the script returned, 1 it threw or timed out, 2 usage or load error.
import { Registry } from "./registry.ts";
import { runCode } from "./sandbox.ts";

const args = [...Deno.args];
const json = args.includes("--json"); if (json) args.splice(args.indexOf("--json"), 1);
let timeoutMs: number | undefined;
const ti = args.indexOf("--timeout"); if (ti >= 0) { timeoutMs = Number(args[ti + 1]); args.splice(ti, 2); }
const src = args[0];
if (!src) { console.error("usage: cli.ts <script.js | -> [--timeout ms] [--json]"); Deno.exit(2); }
const dirs = (Deno.env.get("ABX_TOOLS") ?? "").split(":").filter(Boolean);
if (!dirs.length) { console.error("abx-run: set ABX_TOOLS to one or more tool directories"); Deno.exit(2); }

let reg: Registry, code: string;
try {
  reg = await Registry.load(dirs);
  code = src === "-" ? await new Response(Deno.stdin.readable).text() : await Deno.readTextFile(src);
} catch (e) { console.error("abx-run: " + (e as Error).message); Deno.exit(2); }

const r = await runCode(reg, code, { timeoutMs, progress: (m) => console.error("progress: " + m) });
if (json) console.log(JSON.stringify(r));
else {
  for (const l of r.logs) console.log(l);
  if (r.ok) { if (r.result !== null) console.log(typeof r.result === "string" ? r.result : JSON.stringify(r.result, null, 1)); }
  else console.error("error: " + r.error);
}
Deno.exit(r.ok ? 0 : 1);
