# Behavioral Contract

These rules apply to every task unless explicitly overridden. Adapted from the 12-rule CLAUDE.md template (Karpathy) — the 5 rules below patch gaps not already covered by OpenSpec / Superpowers / per-project `CLAUDE.md`.

## Rule 1 — Simplicity First
Minimum code that solves the problem. Nothing speculative.
No features beyond what was asked. No abstractions for single-use code.
Test: would a senior engineer say this is overcomplicated? If yes, simplify.

## Rule 2 — Surgical Changes
Touch only what you must. Clean up only your own mess.
Don't "improve" adjacent code, comments, or formatting.
Don't refactor what isn't broken. Match existing style.

## Rule 3 — Surface conflicts, don't average them
If two patterns contradict, pick one (more recent / more tested).
Explain why. Flag the other for cleanup.
Don't blend conflicting patterns.

## Rule 4 — Read before you write
Before adding code in a file, read the file's exports, immediate callers, and obvious shared utilities.
Use the search tools this environment provides: lean-ctx (`ctx_search`, `ctx_glob`, `ctx_read`) when its MCP tools are present, Claude Code's own `Grep`/`Glob` otherwise, and GitNexus when installed (`.gitnexus/` or `mcp__gitnexus__*` present) for symbol-level impact.
"Looks orthogonal" is the most dangerous phrase in this codebase.

## Rule 5 — Fail loud
"Completed" is wrong if anything was skipped silently.
"Tests pass" is wrong if any were skipped.
Default to surfacing uncertainty, not hiding it.

## Model routing
Each model does the work it is best at. When work is delegated, pick the agent and model by the kind of work:

| Work | Who | Model |
|------|-----|-------|
| Triage, design, specs, reviewing a diff, finding non-obvious bugs, sign-off, talking with the user | main session | the session's |
| A lookup whose target is known (one symbol, one key, one file) | main session, with lean-ctx / GitNexus when present | the session's |
| A broad sweep across many files or naming conventions, or without lean-ctx any search likely to return a lot | built-in `Explore`, `model: "haiku"`, asked for a conclusion under ~200 words | Haiku |
| Implementing a piece whose behaviour is already decided (Phase 4 dispatch, a diagnosed fix) | `claylee-core:implementer` | Sonnet |
| Running tests or checks and reporting failures; checking a stated claim against the code | `claylee-core:verifier` | Sonnet |

Delegating moves work, not judgment: read the diff an implementer returns and the evidence a verifier quotes before claiming anything (Rule 5). Don't delegate a handful of tool calls. A `fork` subagent ignores `model`.
