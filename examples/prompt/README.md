# prompt fixture — a workspace the prompt mod can be tried on
Run from this folder: `cd examples/prompt && claude --plugin-dir ../../.abx/mods/prompt`
Then ask the model what extra instructions and tools it sees.
It should know the `hello` section, a note on Bash, and no LSP tool.
Check the folder: `.abx/standards/prompt/scripts/check --root examples/prompt` (from the repo root).
