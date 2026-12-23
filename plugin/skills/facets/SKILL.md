---
description: Use when someone wants to meet, switch, or coordinate the facets working in this folder.
disable-model-invocation: true
---
Run doctor with the launcher at "${CLAUDE_PLUGIN_ROOT}/bin/abx". Explain who is here and which facet is active. Use /abx:install to bring another one. When asked to switch use use NAME and start a fresh session. Switching in the current chat would mix the two histories.

When asked to share work, agree on a short task and next step. Run share TOPIC TEXT only for context approved for delegates. Use delegate to preview exactly what the hook adds for subagents. Keep personal facts and unrelated history out of delegation prompts. To hand work to another registered facet use --facet NAME thread TOPIC TEXT with an approved summary. Quote each argument separately. Never copy a whole conversation into a handoff.
