import type { Tool } from "../engine/tool.ts";

/** Relative paths resolve against ABX_ROOT, else the server's working directory. */
const root = () => Deno.env.get("ABX_ROOT") ?? Deno.cwd();
const abs = (p: string) => (p.startsWith("/") ? p : `${root()}/${p}`);

/** "@@ old" / "@@ new" marker lines, in pairs; the text between markers, minus the newline before the next marker. */
function parse(blocks: string): { old: string; new: string }[] {
  const lines = blocks.replace(/\n$/, "").split("\n");
  const out: { old: string; new: string }[] = [];
  let want: "old" | "new" | undefined, cur: string[] = [], pair: { old?: string } = {};
  const close = () => {
    if (!want) return;
    if (want === "old") pair.old = cur.join("\n");
    else { out.push({ old: pair.old!, new: cur.join("\n") }); pair = {}; }
  };
  for (const l of lines) {
    if (l === "@@ old" || l === "@@ new") {
      const kind = l.slice(3) as "old" | "new";
      if (kind !== (want === "old" ? "new" : "old")) throw new Error(`blocks: unexpected "${l}"; markers alternate "@@ old", "@@ new"`);
      close(); want = kind; cur = [];
    } else if (want) cur.push(l);
    else if (l.trim()) throw new Error("blocks: text before the first @@ old marker");
  }
  if (want !== "new") throw new Error('blocks: must end with an "@@ new" block');
  close();
  return out;
}

const tool: Tool = {
  name: "edit",
  effects: ["read", "write"],
  description: "Use when: you need to change text in an existing file. blocks holds one or more pairs: a line \"@@ old\", the exact text to find, a line \"@@ new\", the replacement. Each old text must occur exactly once; every anchor is checked before anything is written, so a missing or ambiguous anchor fails and leaves the file unchanged.",
  input: {
    type: "object",
    properties: {
      file: { type: "string", description: "file path; relative paths resolve against ABX_ROOT or the working directory" },
      blocks: { type: "string", description: "pairs of \"@@ old\" and \"@@ new\" marker lines, each followed by its text; the newline before the next marker is not part of the text" },
    },
    required: ["file", "blocks"],
  },
  async run({ file, blocks }: { file: string; blocks: string }) {
    const p = abs(file);
    let text = await Deno.readTextFile(p);
    const edits = parse(blocks);
    let replacements = 0;
    // All work happens on the string in memory; the file is written once, after every anchor has passed.
    edits.forEach((e, i) => {
      if (!e.old) throw new Error(`edit ${i + 1}: old text is empty`);
      const parts = text.split(e.old);
      const n = parts.length - 1;
      if (n === 0) throw new Error(`edit ${i + 1}: anchor not found in ${file}; nothing was written`);
      if (n > 1) throw new Error(`edit ${i + 1}: anchor found ${n} times in ${file}; add context; nothing was written`);
      text = parts.join(e.new); // join, not replace: new text is inserted literally ($& means $&)
      replacements += n;
    });
    await Deno.writeTextFile(p, text);
    return { file, replacements };
  },
};
export default tool;
