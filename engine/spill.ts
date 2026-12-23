// spill(): an answer over the cap does not go into the model's context whole. Its full text is written to a file
// (ABX_SPILL_DIR, else <TMPDIR or /tmp>/abx-spill), and what comes back is its head and tail around a marker that
// gives the size and the path, so the rest is one cat/file() away. Like Claude Code's own REPL, which keeps head and
// tail and saves big shell output to a file. A spill that cannot be written says so in the marker, never silently.
// Each spill first deletes this dir's spill files older than a day (only names spill() itself makes), so they don't pile up.
export function spillDir(): string {
  return Deno.env.get("ABX_SPILL_DIR") ?? `${(Deno.env.get("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/abx-spill`;
}

export function spill(s: string, max: number, dir = spillDir()): string {
  if (s.length <= max) return s;
  let where: string;
  try {
    Deno.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // /tmp is shared: a folder someone else made there first could be read or swapped by them
    const me = Deno.uid();
    if (me !== null && (Deno.lstatSync(dir).uid !== me || Deno.statSync(dir).uid !== me)) throw new Error(`${dir} belongs to another user`);
    prune(dir);
    const f = `${dir}/${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}.txt`;
    Deno.writeTextFileSync(f, s, { mode: 0o600 });
    where = `the whole output (${s.length} chars) is in ${f}`;
  } catch (e) {
    where = `the whole output (${s.length} chars) could NOT be saved (${(e as Error).message}); the middle is lost`;
  }
  const half = Math.floor(max / 2);
  return s.slice(0, half) + `\n… [${s.length - max} chars cut; ${where}] …\n` + s.slice(-half);
}

const OURS = /^\d{4}-\d{2}-\d{2}T[\d-]+Z-[0-9a-f]{8}\.txt$/;
/** Deletes spill files older than maxAgeMs in dir; anything not named the way spill() names files is left alone. */
export function prune(dir: string, maxAgeMs = 24 * 3600_000) {
  const cut = Date.now() - maxAgeMs;
  for (const e of Deno.readDirSync(dir)) {
    if (!e.isFile || !OURS.test(e.name)) continue;
    try { if ((Deno.statSync(`${dir}/${e.name}`).mtime?.getTime() ?? Infinity) < cut) Deno.removeSync(`${dir}/${e.name}`); } catch { /* gone or unreadable: next */ }
  }
}
