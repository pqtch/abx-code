# git — rules

- **Subject:** `<area>: <what changed>` (the shape and examples are in spec.json). Say what is different now, not what you did.
- **Path-limited:** commit only your own files, named (`git commit -m "…" -- <paths>`), never `git add -A` in a
  folder others also work in.
- **Never** `--force`, and never skip the hooks. A refused push is said and left.
