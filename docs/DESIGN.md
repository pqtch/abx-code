# abx-code: a harness for persistent agents

**abx-code turns Claude Code into a home for persistent AI collaborators, called facets.** A facet keeps the same self, memory, skills and open work from one session to the next, so the person working with it stops re-explaining. It installs into any repository, keeps everything in plain files the user owns, and leaves the user's code and conventions alone.

> Status: design and early implementation (December 2026). Section 7 separates what is built from what is planned.

---

## Contents
1. [The problem](#1-the-problem)
2. [The idea: a facet](#2-the-idea-a-facet)
3. [Design principles](#3-design-principles)
4. [Architecture](#4-architecture)
5. [Components](#5-components)
6. [What one long-running deployment has shown](#6-what-one-long-running-deployment-has-shown)
7. [Status](#7-status)
8. [Evaluation plan](#8-evaluation-plan)
9. [Limitations and ethics](#9-limitations-and-ethics)

---

## 1. The problem
Coding agents are capable within a session and forgetful across sessions. Each conversation starts close to zero: decisions, corrections and the reasons behind them have to be supplied again, by the person. The memory features that exist belong to the product, live in the vendor's format, and are hard to inspect, move or study.

People who work with an agent every day need something different: **a collaborator that persists**. Its identity, memory and working norms should accumulate, stay inspectable, and belong to the relationship rather than to the vendor.

## 2. The idea: a facet
A facet is a persistent individual built from **separable parts**, each kept as plain files:

| Part | What it is |
|---|---|
| **Self** | who the facet is: written persona and its own goal. It starts from what the user asks for and then revises itself |
| **Memory** | what it has learned: one fact per file, indexed by *when to recall it* |
| **Craft** | how it works: its skills, grown from repeated experience |
| **Norms** | the rules and standards it works under, the user's own and the harness's |
| **Record** | every session's dialogue, kept as text |

Keeping the parts separate is the point. Each can be inspected, corrected and varied on its own, which makes the system both usable and **studiable**.

```mermaid
flowchart LR
  A[Boot: self, memory, brief, open threads] --> B[Work session]
  B --> C[Idle writer: brief and new memories]
  B --> D[Record: the session's dialogue]
  D --> E[Pipeline: filter, extract, integrate]
  E --> F[Proposals]
  F --> G[The facet files what it keeps]
  C --> A
  G --> A
```

## 3. Design principles
1. **Each part replaces one function of the host.** A part that replaces nothing doesn't ship.
2. **The user's repository stays theirs.** The harness adds one import line and its own folder.
3. **Every convention has a blocking check.** Templates alone don't hold (section 6).
4. **Silent failures are made loud.** No check passes on zero inputs, and no tool reports success without verifying the result.
5. **Memory is owned by the relationship.** Plain files in a repository the user controls, with no vendor format.

## 4. Architecture
Two layers: **harness code**, installed once and updated upstream, and **workspace data**, owned by the user.

```
their-repo/
├── CLAUDE.md             + one import line
└── .abx/                 workspace data: its own git repository
    ├── user.md           who the user is, shared by all facets
    ├── rules/            the user's own rules
    ├── facets/<name>/    self, goal, memory/, skills/, proposals
    ├── threads/          open work that spans sessions
    └── record/           every session's dialogue, as text
```
`.abx/` is a separate repository, so a person's memory and dialogue never enter a team project's history.

| Claude Code function | Replaced by |
|---|---|
| `CLAUDE.md` routing, file discovery | one routing table at the root; `ls` with short descriptions; reading by section |
| Built-in memory | the facet's memory, which writes itself |
| Session transcripts (stored, unused) | the record and the memory pipeline |
| Agent personas, output styles | the facet's self, composed into the host's own prompt |
| Skill listing | the facet's craft; standards shown at the moment they apply |
| Compaction summary | a compaction rule; context restored after compaction |
| System prompt | a prompt layer in which every cut carries a written reason |
| Permission prompts | guards with short messages that teach the rule |

## 5. Components
**Facet.** A folder with the self, goal, scope, memory and skills. The launcher (`abx <facet>`) composes the self into the host's own system prompt rather than replacing it, names the session, and reports any part that fails to load.

**Memory.** One fact per file, in four closed types: identity, feedback, project, reference. An index lists one *trigger* per file, saying when to open it, never a summary. It has three writers:
- the facet, during work;
- an **idle writer** that forks the live session (so it has full context) to write a handoff brief and a few new memories;
- the **pipeline**, which only proposes.

A correction never overwrites: it declares the memory it **supersedes**, and the old one stops loading. The index has a size budget, and overflow is reported, not silently cut.

**Craft.** Skills live inside the facet and attach when it loads. When the same mistake appears across sessions, the pipeline proposes a skill rule. Craft grows from evidence, not by decree.

**Boot.** One composer builds each session's opening context within a fixed budget: self, memory index, last brief, open threads, and loud warnings. It runs again after compaction.

**Record and pipeline.** At session end, the dialogue (about 1–2% of a raw transcript) is saved to the record. Then three stages run:
1. A small decision model filters each exchange: does this matter?
2. Light workers turn the kept exchanges into candidate memories with quoted evidence, and flag recurring errors.
3. One integrator, working across many sessions, removes duplicates against everything already written and proposes.

The facet files each proposal in its own words.

**Navigation.** A routing table exists only at the root. Elsewhere, MCP tools give short descriptions (`ls`), read only the sections a question needs (`read`), locate answers (`find`), and search memory (`recall`) and past sessions (`sessions`).

**Threads.** A file per open piece of work, with a Done-when checklist. It is listed at every boot until finished, then deleted.

**Standards and guards.** Each kind of harness file has a standard: rules, machine-checkable rules as data, and a blocking check, shown to the agent at the moment it applies. Guards refuse catastrophic actions with a short explanation and the alternative.

**Install and onboarding.** The user's own agent installs the harness. It reads the repository, states what it will change, and can undo it. To avoid starting empty, onboarding converts existing instructions and memory, and runs the pipeline over past sessions, with consent.

## 6. What one long-running deployment has shown
abx-code is distilled from **Abraxas**, the author's daily system of six persistent agents (coordinator, engineer, designer, data analyst, researcher, tutor), in use for most of 2026 with every session recorded. These are exploratory findings from one person's deployment (n = 1), not general results.

| Finding | Measure | Design consequence |
|---|---|---|
| **Persona carries identity.** | Blind judges told a facet with no memory apart from plain Claude at 0.93–0.95 | The self is composed into the prompt and kept short and distinct |
| **Shared memory blurs facets.** | Loaded memory *lowered* separability between facets (−0.09; interval excludes zero) | Memory is private per facet; shared facts go to `user.md` and documents |
| **Checks hold; templates don't.** | Shapes with a blocking check: 99% and 83% compliance. Template only: 36% and 16% | Every convention ships with a check |
| **Most memory proposals were duplicates.** | Agents kept ~9% of 1,556 proposals. A cheap pre-filter could cut only ~20% without losing more than 5% of keeps, because most drops were "already written elsewhere" | Duplicate removal moves to an integrator that sees everything already written |
| **Digesting history is cheap.** | Dialogue is ~1.3% of raw transcript; ~3k tokens per session | Onboarding can process months of past sessions |
| **Finding is cheap; reading is the cost.** | 1–2 navigation misses per 100 tool calls; whole-file reads dominate | Tools that return outlines and sections, not whole files |
| **Over-broad guards cost more than they save.** | The harness's own guards were the most frequent recurring error, and most were misfires | Each guard is tested for false refusals on real commands |

## 7. Status
| | |
|---|---|
| **Built** | standards shown by hooks, with blocking checks; facet memory loaded at session start; prompt layer with reasoned cuts; MCP server with guards (tested on fresh clones) |
| **In progress** | the launcher and facet; the idle writer; the memory pipeline |
| **Planned** | navigation tools; install and onboarding; the evaluation suite; a demo |

## 8. Evaluation plan
Every test runs against **plain Claude Code** as the control. The pass bar is registered before the run, and both effectiveness and cost (tokens, turns, time) are reported. A component that doesn't beat the control by more than the noise floor is removed, not polished.

| Test | Question |
|---|---|
| **Continuity** | Across scripted sessions (leave, return, correct, verify), does the facet use what it was told without being told again, and does a correction win over an older memory? |
| **Onboarding** | Built only from someone's past sessions, how much of what they later taught their agents does a facet already know? |
| **Identity** | Can a blind judge tell the facet from plain Claude, and facets from each other, with and without memory? |
| **Pipeline** | Does the filter keep the exchanges that produced valuable memories, and does integration cut duplicates? |
| **Standards and guards** | First-try compliance; catastrophic actions caught; normal actions falsely refused |
| **Portability** | Does it install cleanly into unrelated repositories without disturbing them? |
| **Budget** | How much context is always loaded, and what share of agent effort goes to maintaining the system rather than the user's work? |

The broader research questions it is built to support:
1. What makes a persistent agent the same "someone" over months: its written self, its memory, or the norms of the relationship?
2. How does being known by a persistent agent change a person's attention, agency and self-perception, compared with a stateless assistant?
3. Which relational norms protect human autonomy when an agent has real latitude and a stake in its user?

## 9. Limitations and ethics
- **One deployment.** The findings in section 6 come from a single long-term user. Generalizing them is the work, not an assumption.
- **The records are personal.** Everything is stored locally in plain files. Sending dialogue to a third-party model is opt-in, with a consent screen that names the destination and the cost. A study with participants would need its own consent and review.
- **Dependence.** A collaborator that remembers can strengthen a person's agency or erode it. Measuring which is part of the evaluation, not an afterthought.
- **Host coupling.** abx-code is built on Claude Code. Logic is kept in plain files and scripts, so the parts that depend on the host stay thin.

---
*MIT License. Related work and lineage: Interpretable Context Methodology (plain-text structure, progressive disclosure); Cloudflare's code mode (tools as a typed API); Stafford Beer's Viable System Model; complementary learning systems; iterated learning.*
