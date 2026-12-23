---
description: Use when a person wants to bring a personal facet to this folder or start a new relationship.
disable-model-invocation: true
---
Ask what name they want to use (offer Ada), what they hope to do together, and whether they want to bring an existing facet here. Use simple language. Offer to draft two short first-person sentences, one for the facet's self and one long-term goal. Confirm them before saving. An existing facet brings its approved personal preferences here. Its other projects stay separate.

Explain that saving conversations locally allows session search and overnight learning. It saves prompts and final replies, which can include sensitive details. Leave it off unless the person opts in. Saved information selected for context goes to their model. No extra model calls are needed.

Use the launcher at "${CLAUDE_PLUGIN_ROOT}/bin/abx". Pass each value as a separate safely quoted argument. Never evaluate user text as code.
- New facet, use join NAME --self SENTENCE --goal GOAL. Use a lowercase ASCII slug. For an existing facet use join NAME alone.
- Use use NAME to make it the default for new sessions. If they opted in, use record on.
- Verify with doctor. Tell them to start a fresh conversation, then try "thread garden: Choose herbs for the shaded bed". Mention /abx:review for learning and /abx:facets for switching.
