import type { Tool } from "../engine/tool.ts";

/** Relative paths resolve against ABX_ROOT, else the server's working directory. */
const root = () => Deno.env.get("ABX_ROOT") ?? Deno.cwd();
const abs = (p: string) => (p.startsWith("/") ? p : `${root()}/${p}`);

const tool: Tool = {
  name: "write",
  effects: ["write"],
  description: "Use when: you need to create a file or replace one whole. Creates missing parent directories. For a small change to an existing file use edit.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", description: "file path; relative paths resolve against ABX_ROOT or the working directory" },
      content: { type: "string", description: "the full new content" },
    },
    required: ["path", "content"],
  },
  async run({ path, content }: { path: string; content: string }) {
    const p = abs(path);
    await Deno.mkdir(p.slice(0, p.lastIndexOf("/")) || "/", { recursive: true });
    await Deno.writeTextFile(p, content);
    return { path, bytes: new TextEncoder().encode(content).length };
  },
};
export default tool;
