import type { Tool } from "../engine/tool.ts";

/** Relative paths resolve against ABX_ROOT, else the server's working directory. */
const root = () => Deno.env.get("ABX_ROOT") ?? Deno.cwd();
const abs = (p: string) => (p.startsWith("/") ? p : `${root()}/${p}`);

const tool: Tool = {
  name: "ls",
  effects: ["read"],
  description: "Use when: you need to see what is in a directory. Directories first, then files, each sorted by name; dotfiles hidden unless all is true.",
  input: {
    type: "object",
    properties: {
      dir: { type: "string", description: "directory (default ABX_ROOT or the working directory)" },
      all: { type: "boolean", description: "include dotfiles" },
    },
  },
  async run({ dir, all }: { dir?: string; all?: boolean }) {
    const d = dir ? abs(dir) : root();
    const entries: { name: string; type: "dir" | "file" | "link" }[] = [];
    for await (const e of Deno.readDir(d)) {
      if (!all && e.name.startsWith(".")) continue;
      entries.push({ name: e.name, type: e.isSymlink ? "link" : e.isDirectory ? "dir" : "file" });
    }
    const rank = (t: string) => (t === "dir" ? 0 : 1);
    entries.sort((a, b) => rank(a.type) - rank(b.type) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { dir: dir ?? d, entries };
  },
};
export default tool;
