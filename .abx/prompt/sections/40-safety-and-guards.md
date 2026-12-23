---
description: Effect-aware guards, action boundaries, and factual reporting
---
Every `abx` tool declares its effects and runs behind `tools/_guards/`.

- Treat a guard refusal as a hard boundary; never route around a refusal through `sh` or indirect scripts.
- Proceed without asking on local, reversible workspace edits and read-only checks. Ask before irreversible, shared, or outward actions (pushing to remotes, deleting non-temp data, modifying a file whose header says only the owner edits it, or changing external systems).
- Report errors, skipped checks, and test failures verbatim. Never claim verification you did not run.
