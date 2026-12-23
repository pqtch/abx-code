// The abx MCP server (stdio). Lists every registered tool, plus run(code): code mode over the same tools.
// Usage: ABX_TOOLS=/dir/a:/dir/b deno run -A server.ts
import { Server } from "@mcp/sdk/server/index.js";
import { StdioServerTransport } from "@mcp/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@mcp/sdk/types.js";
import { Registry } from "./registry.ts";
import { runCode } from "./sandbox.ts";
import { spill } from "./spill.ts";
import { declare } from "./types.ts";

const MAX = Number(Deno.env.get("ABX_MAX_CHARS") ?? 24_000);
const dirs = (Deno.env.get("ABX_TOOLS") ?? "").split(":").filter(Boolean);
if (!dirs.length) { console.error("abx: set ABX_TOOLS to one or more tool directories"); Deno.exit(2); }
const reg = await Registry.load(dirs);

const clip = (s: string) => spill(s, MAX);
const text = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v, null, 1);

const RUN_DESC = `Run a JavaScript async function body in this session's sandbox. The sandbox itself has no file, network or process access; its only reach is the abx functions below, and every call passes the guards. State persists: top-level const/let/function/class and globalThis properties from one run() are there in the next (a timeout or crash restarts the sandbox, and the result says the state is gone). Runs queue, one at a time. Use \`return\` for the value you want back; console.log (or log) lines come back too. Keep big results in variables and return only what you need.
Output over ABX_MAX_CHARS (default 24000) comes back as head and tail plus the path of a file holding all of it. Up to 30 s after a run starts the next waits for it; past that the next starts beside it (shared globals, so they can race), and a timeout of either ends the sandbox for both.
Shortcuts, each one abx call (only when that tool is loaded): image(path) -> abx.image, the picture comes back with the result (at most 8 a run); preview(value, n) cuts a value to n chars (no call); sh(cmd) or sh\`cmd\` -> abx.sh, resolves {code, stdout, stderr}; file(path).text() / .lines() / .json() / .slice(offset, limit) -> abx.cat; write(path, content) -> abx.write; edit(path, old, new) -> abx.edit, exact text, every anchor checked first.

${declare(reg.tools.values())}`;

const server = new Server({ name: "abx", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, () => ({
  tools: [
    { name: "run", description: RUN_DESC, inputSchema: { type: "object", properties: { code: { type: "string", description: "async function body; may use await and return" }, timeout_ms: { type: "number", description: "the script's limit, default 60000; a call to a tool with its own limit (shown in its description) is given that long" } }, required: ["code"] } },
    ...[...reg.tools.values()].map((t) => ({ name: t.name, description: t.description, inputSchema: t.input })),
  ],
}));

// A guard's ask goes to the person through MCP elicitation, when the client offers it; else the ask is a refusal.
const ask = async (message: string): Promise<boolean> => {
  if (!server.getClientCapabilities()?.elicitation) throw new Error(`${message} (needs a yes, and this client cannot ask)`);
  const r = await server.elicitInput({ message, requestedSchema: { type: "object", properties: { allow: { type: "boolean", title: "Allow this call?" } }, required: ["allow"] } });
  return r.action === "accept" && (r.content as any)?.allow === true;
};

server.setRequestHandler(CallToolRequestSchema, async (req: any, extra: any) => { // typed any: the SDK's handler overloads don't infer here (failed deno check before too)
  const { name, arguments: args = {} } = req.params;
  // A long tool's progress goes back as MCP progress notifications when the client sent a progressToken (they also
  // reset a client's timeout that counts from the last progress); a cancelled request stops the call (extra.signal).
  const token = req.params._meta?.progressToken;
  let n = 0;
  const progress = (message: string) => {
    if (token === undefined) return;
    extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: ++n, message } }).catch(() => {});
  };
  try {
    if (name === "run") {
      const r = await runCode(reg, String((args as any).code ?? ""), { timeoutMs: (args as any).timeout_ms, ask, progress, signal: extra.signal });
      const parts = [...r.logs.map((l) => "log: " + l)];
      parts.push(r.ok ? text(r.result) : "error: " + r.error);
      const images = (r.images ?? []).map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType }));
      return { content: [{ type: "text", text: clip(parts.join("\n")) }, ...images], isError: !r.ok };
    }
    const warns: string[] = [];
    const v = await reg.call(name, args, "mcp", { ask, warn: (m) => warns.push("[guard warn] " + m), progress, signal: extra.signal });
    return { content: [{ type: "text", text: clip([...warns, text(v)].join("\n")) }] };
  } catch (e) {
    return { content: [{ type: "text", text: "error: " + ((e as Error)?.message ?? String(e)) }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
