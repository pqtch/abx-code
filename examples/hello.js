// A code-mode script: no model needed. Run it with `cd engine && deno task demo`.
// Inside run(), the shortcuts sh, file, write and edit are one tool call each; other tools are abx.<name>(input).
// Every call passes the guards first.
// The scratch file's path comes from the host, so nothing is hardcoded.
const tmp = (await sh("mktemp")).stdout.trim();

const listing = await abx.ls({ dir: "." });
log("abx.ls: " + listing.entries.length + " entries, first: " + (listing.entries[0]?.name ?? "(none)"));

const w = await write(tmp, "hello from code mode\nsecond line\n");
log("write: " + w.bytes + " bytes to " + tmp);

log("file().text(): " + JSON.stringify(await file(tmp).text()));

const e = await edit(tmp, "hello", "hi");
log("edit: " + e.replacements + " replacement");

const first = await file(tmp).slice(1, 1);
log("file().slice(1, 1): " + JSON.stringify(first));

const s = await sh("echo shell says hi");
log("sh: exit " + s.code + ", " + s.stdout.trim());

let refused = "";
try {
  await sh("echo rm -rf /"); // the guard reads the text, so echo is refused too, and harmless if the guard is missing
  log("sh echo rm -rf /: NOT refused (guard missing?)");
} catch (err) {
  refused = err.message;
  log("sh echo rm -rf /: " + refused);
}
await sh("rm -f " + tmp); // removed at the end

return { file: tmp, edited: first, shell: s.stdout.trim(), refused };
