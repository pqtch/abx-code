import { assert, assertEquals, assertMatch, assertRejects } from "jsr:@std/assert@1";
import { Registry } from "../../engine/registry.ts";

const TOOLS = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const reg = await Registry.load([TOOLS]); // guards load too, so every call below goes through them

/** A fresh ABX_ROOT for one test. */
async function withRoot(fn: (root: string) => Promise<void>) {
  const root = await Deno.makeTempDir({ prefix: "abx-tools-" });
  const old = Deno.env.get("ABX_ROOT");
  Deno.env.set("ABX_ROOT", root);
  try { await fn(root); } finally {
    if (old === undefined) Deno.env.delete("ABX_ROOT"); else Deno.env.set("ABX_ROOT", old);
    await Deno.remove(root, { recursive: true });
  }
}
const call = (name: string, input: unknown) => reg.call(name, input, "mcp") as Promise<any>;

Deno.test("loads the five tools and the deletes guard", () => {
  assertEquals([...reg.tools.keys()].sort(), ["cat", "edit", "ls", "sh", "write"]);
  assertEquals(reg.guards.map((g) => g.name), ["deletes"]);
  for (const t of reg.tools.values()) assertMatch(t.description, /^Use when: /);
});

Deno.test("write creates parent dirs; cat returns it; relative paths use ABX_ROOT", () => withRoot(async (root) => {
  assertEquals(await call("write", { path: "a/b/c.txt", content: "x\ny\n" }), { path: "a/b/c.txt", bytes: 4 });
  assertEquals(await Deno.readTextFile(root + "/a/b/c.txt"), "x\ny\n");
  assertEquals(await call("cat", { path: "a/b/c.txt" }), { path: "a/b/c.txt", text: "x\ny", lines: 2 });
}));

Deno.test("cat: 1-based window, and refusals", () => withRoot(async (root) => {
  await Deno.writeTextFile(root + "/f.txt", "1\n2\n3\n4\n5\n");
  assertEquals((await call("cat", { path: "f.txt", offset: 2, limit: 2 })).text, "2\n3");
  assertEquals((await call("cat", { path: "f.txt", offset: 4 })).text, "4\n5");
  await assertRejects(() => call("cat", { path: "." }), Error, "not a regular file");
  await Deno.writeFile(root + "/big.bin", new Uint8Array(4 * 1024 * 1024 + 1));
  await assertRejects(() => call("cat", { path: "big.bin" }), Error, "refuses files over");
}));

const blk = (...pairs: [string, string][]) => pairs.map(([o, n]) => `@@ old\n${o}\n@@ new\n${n}\n`).join("");

Deno.test("edit: replaces, multi-line text, several pairs; an ambiguous anchor fails", () => withRoot(async (root) => {
  await Deno.writeTextFile(root + "/f.txt", "foo bar foo\nline2\nline3\n");
  await assertRejects(() => call("edit", { file: "f.txt", blocks: blk(["foo", "z"]) }), Error, "2 times");
  assertEquals(await call("edit", { file: "f.txt", blocks: blk(["bar", "baz"], ["line2\nline3", "L"]) }), { file: "f.txt", replacements: 2 });
  assertEquals(await Deno.readTextFile(root + "/f.txt"), "foo baz foo\nL\n");
  await call("edit", { file: "f.txt", blocks: "@@ old\nL\n@@ new\n" }); // empty new text deletes the line's text
  assertEquals(await Deno.readTextFile(root + "/f.txt"), "foo baz foo\n\n");
}));

Deno.test("edit rejects malformed blocks", () => withRoot(async (root) => {
  await Deno.writeTextFile(root + "/f.txt", "abc");
  await assertRejects(() => call("edit", { file: "f.txt", blocks: "@@ old\nabc\n" }), Error, "@@ new");
  await assertRejects(() => call("edit", { file: "f.txt", blocks: "@@ new\nabc\n" }), Error, "unexpected");
  assertEquals(await Deno.readTextFile(root + "/f.txt"), "abc");
}));

Deno.test("edit checks every anchor before writing: a bad second anchor leaves the file unchanged", () => withRoot(async (root) => {
  await Deno.writeTextFile(root + "/f.txt", "one two");
  await assertRejects(() => call("edit", { file: "f.txt", blocks: blk(["one", "1"], ["missing", "x"]) }), Error, "not found");
  assertEquals(await Deno.readTextFile(root + "/f.txt"), "one two");
}));

Deno.test("edit inserts new literally ($& is not expanded)", () => withRoot(async (root) => {
  await Deno.writeTextFile(root + "/f.txt", "price: X");
  await call("edit", { file: "f.txt", blocks: blk(["X", "$& $1 $$"]) });
  assertEquals(await Deno.readTextFile(root + "/f.txt"), "price: $& $1 $$");
}));

Deno.test("sh: output, non-zero exit returned not thrown, cwd", () => withRoot(async (root) => {
  const ok = await call("sh", { command: "echo hi; pwd" });
  assertEquals(ok.code, 0);
  assertEquals(ok.stdout, "hi\n" + (await Deno.realPath(root)) + "\n");
  const bad = await call("sh", { command: "echo oops >&2; exit 3" });
  assertEquals([bad.code, bad.stderr], [3, "oops\n"]);
  await Deno.mkdir(root + "/sub");
  assertEquals((await call("sh", { command: "pwd", cwd: "sub" })).stdout, (await Deno.realPath(root + "/sub")) + "\n");
}));

Deno.test("ls: dirs first, sorted, dotfiles hidden unless all", () => withRoot(async (root) => {
  await Deno.mkdir(root + "/zdir"); await Deno.mkdir(root + "/adir");
  await Deno.writeTextFile(root + "/b.txt", ""); await Deno.writeTextFile(root + "/a.txt", ""); await Deno.writeTextFile(root + "/.hid", "");
  await new Deno.Command("ln", { args: ["-s", root + "/a.txt", root + "/lnk"] }).output(); // Deno.symlink needs unscoped permissions
  const names = (r: any) => r.entries.map((e: any) => e.name + ":" + e.type);
  assertEquals(names(await call("ls", {})), ["adir:dir", "zdir:dir", "a.txt:file", "b.txt:file", "lnk:link"]);
  assert(names(await call("ls", { all: true })).includes(".hid:file"));
  assertEquals(names(await call("ls", { dir: "adir" })), []);
}));

Deno.test("deletes guard refuses the listed forms, through the registry", async () => {
  // sh is stubbed: if the guard ever breaks, this test must fail without running any of these
  const sh = reg.tools.get("sh")!, real = sh.run;
  sh.run = () => Promise.resolve({ code: 0, stdout: "", stderr: "" });
  try { await refusals(); } finally { sh.run = real; }
});

async function refusals() {
  const refused: unknown[] = [
    "rm -rf /", "rm -fr /", "rm -r /", "rm -R /", "rm --recursive /", "rm -rf ~", "rm -rf ~/", "rm -rf $HOME", "rm -rf /*",
    "rm -rf .", "rm -rf ..", "rm -rf *", "rm -f -r /", "rm -r -f /", "echo hi && rm -rf /", "sudo rm -rf '/'",
    "git push --force", "git push -f origin main", "git push --force-with-lease", "git push origin main --force",
    "git push -fu origin main", "git push origin +main", "rm -rf $HOME/", "rm -rf " + Deno.env.get("HOME"), "echo rm -rf /", ["rm -rf /"],
  ];
  for (const command of refused) {
    const e = await assertRejects(() => call("sh", { command }), Error, "refused by guard deletes");
    assert(e instanceof Error, String(command));
  }
  await withRoot(async (root) => {
    await assertRejects(() => call("sh", { command: "rm -rf " + root }), Error, "refused by guard deletes");
  });
}

Deno.test("deletes guard passes ordinary commands", () => withRoot(async (root) => {
  await Deno.mkdir(root + "/build");
  assertEquals((await call("sh", { command: "rm -rf ./build" })).code, 0);
  assertEquals((await call("sh", { command: "ls" })).code, 0);
  assertEquals((await call("sh", { command: "git push" })).code !== undefined, true); // not refused (it fails: no repo)
  assertEquals((await call("sh", { command: "rm file-that-is-not-there" })).code, 1);
}));
