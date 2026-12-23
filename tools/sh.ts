import type { Tool } from "../engine/tool.ts";

/** Relative paths resolve against ABX_ROOT, else the server's working directory. */
const root = () => Deno.env.get("ABX_ROOT") ?? Deno.cwd();
const abs = (p: string) => (p.startsWith("/") ? p : `${root()}/${p}`);

const MAX_MS = 600_000;

const tool: Tool = {
  name: "sh",
  effects: ["exec"],
  timeoutMs: MAX_MS,
  description: "Use when: you need to run a shell command (build, test, git, grep). Runs under bash -c. A non-zero exit is returned as code, not thrown. Default and maximum time is 10 minutes.",
  input: {
    type: "object",
    properties: {
      command: { type: "string", description: "the command line, run by bash -c" },
      cwd: { type: "string", description: "working directory (default ABX_ROOT or the server's)" },
      timeout_ms: { type: "number", description: "kill the command after this long; capped at 600000" },
    },
    required: ["command"],
  },
  async run({ command, cwd, timeout_ms }: { command: string; cwd?: string; timeout_ms?: number }, ctx) {
    return await ctx.sh(["bash", "-c", command], { cwd: cwd ? abs(cwd) : root(), timeoutMs: Math.min(timeout_ms || MAX_MS, MAX_MS) });
  },
};
export default tool;
