import type { Tool } from "../engine/tool.ts";

/** Relative paths resolve against ABX_ROOT, else the server's working directory. */
const root = () => Deno.env.get("ABX_ROOT") ?? Deno.cwd();
const abs = (p: string) => (p.startsWith("/") ? p : `${root()}/${p}`);

const MAX_BYTES = 4 * 1024 * 1024;

const tool: Tool = {
  name: "cat",
  effects: ["read"],
  description: "Use when: you need the text of a file, or a line window of a big one. Lines are 1-based; offset is the first line, limit how many. Refuses files over 4 MB and anything that is not a regular file.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", description: "file path; relative paths resolve against ABX_ROOT or the working directory" },
      offset: { type: "number", description: "first line to return, 1-based (default 1)" },
      limit: { type: "number", description: "how many lines to return (default: to the end)" },
    },
    required: ["path"],
  },
  async run({ path, offset, limit }: { path: string; offset?: number; limit?: number }) {
    const p = abs(path);
    const st = await Deno.stat(p);
    if (!st.isFile) throw new Error(`${path} is not a regular file`);
    if (st.size > MAX_BYTES) throw new Error(`${path} is ${st.size} bytes; cat refuses files over ${MAX_BYTES} bytes`);
    const all = (await Deno.readTextFile(p)).split("\n");
    if (all.length > 1 && all[all.length - 1] === "") all.pop(); // the newline ending the file starts no line
    const start = Math.max(1, Math.floor(offset ?? 1));
    const win = all.slice(start - 1, limit === undefined ? undefined : start - 1 + Math.max(0, Math.floor(limit)));
    return { path, text: win.join("\n"), lines: all.length };
  },
};
export default tool;
