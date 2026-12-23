# engine — abx's MCP server and code mode

One MCP server (stdio, Deno) that serves a directory of tools two ways:
- **each tool as its own MCP tool**, for granular calls and one place to manage them;
- **`run(code)`, code mode**: the model writes one async JavaScript body that calls `abx.<tool>(input)`.
  It runs in a Deno child with **no permissions** (no read, write, run, net or env), kept for the session; its only
  reach is the tools, which run in the server and pass through every guard first.

**What this does not contain.** The tools run as you. The bundled `sh`, `cat`, `edit` and `write` reach any file you
can, so a script that calls them can too. The bundled guard is a seatbelt against two common accidents, not a security
boundary. For untrusted code, load only tools you would hand it, or run the server in a container.

## Layout
| File | What it is |
|---|---|
| [tool.ts](tool.ts) | the `Tool` and `Guard` shapes a tool directory exports |
| [registry.ts](registry.ts) | loads `*.ts` tools and `_guards/*.ts` from each dir in `ABX_TOOLS`; every call goes through the guards |
| [sandbox.ts](sandbox.ts) / [runner.ts](runner.ts) | the code-mode parent and its permissionless child; protocol lines carry a per-run nonce |
| [types.ts](types.ts) | JSON Schema → the `declare const abx` block shown in `run`'s description |
| [lift.ts](lift.ts) | turns a script's top-level declarations into globals, so the next `run()` in the same sandbox sees them |
| [spill.ts](spill.ts) | an answer over the cap is written whole to a file; what returns is its head and tail around a marker with the path |
| [server.ts](server.ts) | the MCP server |
| [cli.ts](cli.ts) | the same `run` with no model, for night jobs and scripts: exit 0 returned, 1 threw, 2 usage |
| [test/](test/) | `deno task test`, run from `engine/` (deno.json lives here; from the repo root the `@mcp/sdk` imports don't resolve): sandbox limits, guards, forged protocol lines, timeouts, long calls, session persistence, spill, parallel runs, late output, an MCP round trip. The tools' own tests are `deno task test:tools` (in [../tools/test/](../tools/test/)); `deno task demo` runs [../examples/hello.js](../examples/hello.js) |

## Long calls
A tool that runs for minutes sets `timeoutMs` (tool.ts). Then:
- the call is stopped at that limit (ToolTimeout); `ctx.sh` starts commands in their own process group (setsid, on
  Linux) and stops the whole group, TERM then KILL;
- a `run()` script that calls it gets at least that long, whatever its own limit (default 60 s);
- a heartbeat goes out every 30 s, beside anything the tool says with `ctx.progress()`: as MCP progress
  notifications when the client sent a progressToken, as `[progress]` lines in `run()`'s logs, on stderr in cli.ts;
- a cancelled MCP request, or a `run()` that ends or times out, stops the calls it was waiting on.

## Settings (env)
- `ABX_TOOLS`: tool directories, colon-separated (required).
- `ABX_GUARD_LOG`: a file every guard warn is appended to, one JSON line each: `{ts, guard, tool, via, warn}`, never the input.
- `ABX_MAX_CHARS`: cap on a result's text (default 24000); read by server.ts. Over it, the text is spilled (spill.ts).
- `ABX_SPILL_DIR`: where spill.ts writes the whole text (default `$TMPDIR/abx-spill`, else `/tmp/abx-spill`); files older than a day are pruned.
- `ABX_ROOT`: read by the bundled tools (`../tools/*.ts`, not the engine): relative paths resolve against it, else the working directory.

## Run
```
ABX_TOOLS=/path/to/tools deno run -A --config deno.json cli.ts script.js   # no model
ABX_TOOLS=/path/to/tools deno run -A --config deno.json server.ts
```
