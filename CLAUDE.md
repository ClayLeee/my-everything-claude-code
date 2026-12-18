# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**my-everything-claude-code** is a Claude Code **marketplace** containing 5 separately-installable plugins. It is NOT a typical application — it is a plugin distribution repository.

The 5 plugins:
- **claylee-core** — behavioral contract rule (with model routing) + `implementer`/`verifier` agents + console.log check + push-guard mod
- **claylee-e2e-testing** — Playwright E2E skill + `/e2e:*` commands
- **claylee-openspec** — OpenSpec workflow injection (conditional on `openspec/` dir) + `retro-doc-sync`, `ship` and `backend-review` skills
- **claylee-cicd-watch** — GitLab commit + pipeline pane mod (`/cicd`)
- **claylee-audit** — isolated project/MR audit skill (`audit`) + progress pane mod (`/audit-progress`)

Install (pick any subset):
```bash
/plugin marketplace add ClayLeee/my-everything-claude-code
/plugin install claylee-core@my-everything-claude-code
/plugin install claylee-e2e-testing@my-everything-claude-code
/plugin install claylee-openspec@my-everything-claude-code
/plugin install claylee-cicd-watch@my-everything-claude-code
/plugin install claylee-audit@my-everything-claude-code
```

## Architecture

### Marketplace + Plugin Structure

The repo is a Claude Code marketplace defined by `.claude-plugin/marketplace.json`, which lists 5 plugins under `plugins/`. Each plugin has its own `.claude-plugin/plugin.json` manifest, and (where applicable) its own `hooks/hooks.json` for event-driven automation. Component directories (`commands/`, `agents/`, `skills/`, `rules/`, `scripts/`) live inside each plugin.

Hook conventions (same across plugins):
- **Matchers** use expressions like `tool == "Bash" && tool_input.command matches "git push"` and `*` for catch-all
- **Handlers** are `node` scripts receiving JSON via stdin and outputting JSON via stdout
- Hooks must never throw — they gracefully degrade and pass through original data on error

### Hook Scripts (distributed across plugins)

All hook scripts are Node.js (pure stdlib, no npm dependencies) under `plugins/<plugin>/scripts/hooks/`:

**claylee-core** (2 scripts):
- **inject-behavioral-contract.js** — injects `rules/behavioral-contract.md` as `additionalContext` at SessionStart. Claude Code loads no `rules/` component from a plugin, so this hook is the only way the contract reaches the model; the file stays in `rules/` as the single source
- **check-console-log.js** — scans all git-changed files for `console.log` (Stop)

### Mods (function-hook modules)

A plugin's `hooks/hooks.json` can name a TypeScript module under `modules` next to its classic `hooks`. Test with `claude plugin test <plugin dir>` and check with `claude plugin validate <plugin dir>`.

**claylee-core** — `hooks/push-guard.ts`: in a project that has `.claude/push-checks.json` (`{ "checks": ["pnpm lint", ...] }`), denies a Bash or PowerShell `git push` until every listed check has passed on the tree being pushed. A check counts when it runs as its own command (`&&` chains allowed, no `||` or `;`) and succeeds; in Bash it may also be the first stage of a pipe (`pnpm test 2>&1 | tail -20`), and the guard then runs the command with `set -o pipefail;` in front so the check's own exit status decides (PowerShell pipes still don't count); it records the working tree's git tree hash (`git stash create`, with untracked files added on top in a scratch index `.git/push-guard.index`, since the stash leaves them out), so committing the checked work, new files included, keeps the pass and any later edit voids it. A pass also counts while the working tree is still the one the checks ran on, so a commit of only this session's files passes while another session's edits stay uncommitted (a toast says the checks ran with those edits present). A check that is interrupted or moved to the background does not count, and a toast says so at once. Projects without the file are untouched. The file may also list `skipWhenOnly` globs (`["openspec/**", "docs/**", "**/*.md"]`): when every file the commits since `@{upstream}` touch matches one (`git diff --name-only @{upstream} HEAD` with `:(exclude,glob)` pathspecs comes back empty), the push goes through with a toast. The tool is called before the commit (the workflow's order is push-checks → commit → push), so it judges the working tree instead: `git diff --name-only @{upstream}` plus `git ls-files --others --exclude-standard`, both empty after the excludes, and it answers without running anything. No upstream, or no `skipWhenOnly`, means checks as before. List only paths no check reads (a formatter that checks `.md` rules out `**/*.md`). `expectedFailures` maps branch globs to checks known to fail there (`{ "feature/llm-wiki*": ["pnpm exec tsc -b"] }`, a branch on an unpublished package): on a matching branch (`git branch --show-current`) they are neither run nor required, and `/push-checks` and a toast at the push say so. A pass survives a pull: each recorded tree also stores the `@{upstream}` it was checked against (`bases:<top>` in `$.store`), and when the pushed HEAD sits on a newer upstream that descends from it, the pass still counts if the upstream's new commits touch none of the files `git diff --name-only @{upstream} HEAD` lists and those files are unchanged from the checked tree (a toast says how the combination is left to CI). The push-checks tool also answers without running anything when the checks already passed on the current content. Only a `git` at a command position counts as a push (start of a line, or after `&&`, `||`, `;`, `|`, `(`), so `git push` inside a string or commit message is not one. The repo is the `-C` path, else the last `cd`/`Set-Location`/`pushd` before the push in the same command (`/c/...` read as `C:/...`), else the session's directory; a path git cannot resolve (an unexpanded `$var`) counts as an unguarded repo. `/push-checks` shows which checks have passed on `HEAD`; `/push-checks run` answers at once and runs them in the background, in order through the shell (`cmd /c` on Windows, `sh -c` elsewhere, 10-minute cap each): the plugin's status line shows `push-checks 3/4 · <check>`, a toast reports the result, and a second `run` while one is going is refused. It stops at the first failure and records the passes. Only the latest run is kept, in `$.store` (per-check durations and the failing check's last 15 lines), and `/push-checks` shows it; nothing is written to disk. `/push-checks` is the person's alone (the model cannot run a mod's slash command), so the model gets the same run as a tool, `mcp__claylee-core__push-checks` (`$.tool.register` in `session.start`, schema listed up front, optional `cwd` for a worktree): it waits for the checks and answers with the verdict and `/push-checks`'s status text, and the push denial points the model to it. The guard runs the checks itself, so they count however the model would have spelled them; waiting on `$.process.run` costs no hook budget. User-facing text is 繁體中文.

**claylee-cicd-watch** — `hooks/register.tsx` + `hooks/gitlab.ts`: a pane of GitLab projects added with `/cicd add <url>` (the full `https://host/group/project` URL only, optional `@branch`), each card the latest commit and pipeline progress, polled every `pollSeconds`. The API token comes from `git credential fill` for the host, never from config. There is no default host: anything but a full URL is refused, so no host lives in config. Keeps a project list per workspace in `$.store` under `projects:<git repo root>` (`storeKeyFor` normalizes the path; the old shared `projects` key is deleted, not migrated, so every workspace starts empty), so only the workspace that added a project polls it and shows it in the pane and status line; its `$.state` contract is `types/index.d.ts`. Keep company hosts out of the repo.

**claylee-audit** — `hooks/register.tsx`: every 3 s it lists `$TEMP`/`$TMPDIR`/`$TMP` + `/claylee-audit`, reads the newest run's `status.json` (written by `run-workers.mjs`, with the runner's `pid` and an `updatedAt` heartbeat every 10 s; on SIGINT/SIGTERM/SIGHUP/SIGBREAK or an error the runner kills its workers' process trees (`taskkill /T` on Windows, the process group elsewhere), marks running jobs `stopped` and queued ones `skipped`, writes `state: "stopped"` and exits) into `$.state`; a `running` run whose heartbeat is over 45 s old is shown as stopped (`runner not responding`), so a hard-killed runner never looks alive. The pane's header reads RUNNING, DONE or STOPPED (`run`, contract in `types/index.d.ts`), shows `audit <done>/<total>` in the status line while a batch runs, and opens the `Audit` pane (46 columns) when the `audit` skill starts (a `skill.prompt` hook, so it counts as asked and shows at any width) and again once per batch (unasked: from 144 columns); `/audit-progress [open|close]` toggles it, and a pane the person closes stays closed until the next audit starts. Rows: queued `·`, running spinner with elapsed time, `✓`/`✗`/`⚠ isolation-breach` with items, duration, and the isolation problems in red. Neither the pane nor the report shows cost.

**claylee-openspec** (1 script):
- **inject-openspec.js** — at SessionStart (startup, resume, clear and compact all fire it), when the project has `openspec/` or `.claude/openspec-enabled`, injects `config/openspec-workflow.summary.md` followed by the absolute path of the full `openspec-workflow.md`. Claude Code caps a hook's `additionalContext` at 10,000 characters and hands the model only a 2,000-character preview of anything longer, so the ~29 KB full doc is never injected itself; keep the summary under the cap and let the model read the full doc from the path when a phase's details matter

### E2E Testing Scripts (in `claylee-e2e-testing`)

Under `plugins/claylee-e2e-testing/skills/e2e-testing/scripts/`, same convention as hook scripts (stdin JSON → stdout JSON, pure stdlib):
- **scaffold.js** — reads templates from `../templates/`, replaces `{{VAR}}` placeholders, writes to target project paths
- **generate-report.js** — calculates test summary stats, generates 繁體中文 markdown report

## Code Conventions

### Script Requirements
- All scripts are self-contained Node.js or Python — **no external npm/pip packages**
- Cross-platform: use `path.join()`, `os.homedir()`, detect platform via `process.platform`
- Error handling: try-catch with silent failures, never crash the plugin
- File I/O: synchronous, check existence before operations, ensure directories exist before writing
- Hook scripts read JSON from stdin and write JSON to stdout; diagnostic output goes to stderr

### Command Frontmatter
Per official Claude Code docs, valid fields: `name`, `description`, `argument-hint`, `model`, `context`, `allowed-tools`, `disable-model-invocation`, `user-invocable`, `agent`, `hooks`. Do NOT use: `category`, `tags`, `args`, `skills` (these have no effect in command frontmatter).

### Hook Matchers and Exit Codes
A hook's `matcher` filters on tool name only (`Write`, `Edit|Write`, `*`); conditions on `tool_input` belong in the script or in the handler's `if` field (one permission rule, e.g. `Bash(git push*)`). A PreToolUse hook blocks only by exiting 2 or by printing a `permissionDecision: "deny"` JSON; exit 1 is a non-blocking error and the tool call goes ahead.

### Commit Convention
Conventional Commits format. AI-assisted commits end with the `Co-Authored-By` line Claude Code supplies for the session's model.

### Git Branching
- `main` — production
- `develop` — development (current active branch)

## Language

- Code and comments: English
- User-facing output (command descriptions): 繁體中文
- Skill YAML frontmatter: English

## Key Components

### Rules (in `claylee-core`)

Injected into every session by the plugin's SessionStart hook (a plugin's `rules/` directory is not loaded by Claude Code on its own):
- **behavioral-contract** — 5 behavioral norms (Simplicity First, Surgical Changes, Surface Conflicts, Read before Write, Fail Loud) adapted from Karpathy's CLAUDE.md template, followed by a **Model routing** table (not a numbered rule): which work stays with the main session, which goes to the built-in `Explore` with `model: "haiku"`, and which to the two agents below. It is the single place the routing is stated; other docs point at the agents, not at the table

### Agents (in `claylee-core`)

Plugin agents under `plugins/claylee-core/agents/`, addressed as `claylee-core:<name>`. Plugin agents cannot set `hooks`, `mcpServers` or `permissionMode`, so neither does; they leave `tools` unset to inherit the session's tools (lean-ctx where installed, native tools otherwise):
- **implementer** (`model: sonnet`) — one decided piece: failing test first, minimum code, only the files in its brief, no git history operations; reports changed files, test counts and anything left open. The OpenSpec workflow's Phase 4 dispatch names it
- **verifier** (`model: sonnet`, `disallowedTools` the editing tools) — runs given commands or checks a stated claim; reports verbatim failures or file:line evidence, never fixes. Bash stays so it can run commands, so its no-shell-write rule is enforced by its instructions only

Model choice elsewhere: `/e2e:analyze|create|maintain|remote|run` carry `model: sonnet` in frontmatter and `/e2e:record` spawns its Phase 2 as a general-purpose agent with `model: "sonnet"` (a `fork` agent ignores `model`); `/e2e:plan` keeps the session's model. `claylee-audit`'s `run-workers.mjs` defaults each job kind (`KIND_MODEL`: review `opus`, check and flow `sonnet`), overridden by `audit.json`'s `model` and then a job's own `model`

### Skills

- **retro-doc-sync** (in `claylee-openspec`) — backfills OpenSpec specs, Superpowers docs and characterization tests for code already merged or pushed (an MR, a branch, a range), without touching production code. `scripts/triage.mjs <range> [repo]` does the deterministic first pass (commit types, `specFlag`, `testGaps`) so the model only judges what it flags; judge per range, not per commit, since a `feat:` is often followed by its `docs(openspec):` commit
- **ship** (in `claylee-openspec`) — the user's one-word close-out and push approval (workflow Rule 0): align → archive → push-checks (auto-fix ≤3 rounds, no behavior change) → commits split by feature → push → remove the session's worktrees/branches → report. Markdown only; it leans on the push-checks tool from claylee-core and stops rather than bypass push-guard. No pipeline wait
- **backend-review** (in `claylee-openspec`) — report-only frontend impact of a backend MR (`!N`), branch, range, or `watch [branch]` (new commits since `lastSeen`, one-line answer when there are none, so `/loop` stays cheap). Reads the backend clone with `git -C` on refs only (fetch, log, diff; never checkout). The clone's path, branch and `lastSeen` live in the project's per-machine `.claude/backend-review.json`, so no company path or host enters this repo
- **audit** (in `claylee-audit`) — finds problems with workers that see only the code: `scripts/export-clean.mjs` exports a commit (whole project, `!N`, `#N`, a branch or a range) through a temporary `GIT_INDEX_FILE` + `checkout-index` (no `.git`) into `$TMPDIR/claylee-audit/<runId>/ws`, strips agent instruction files, AI-tool folders, `openspec/`, `docs/` and every `.md`, writes `CHANGES.patch` for a change review (never the MR description), and detects the stack from every `package.json` two levels deep (`stack.root` is the folder holding the lockfile). `scripts/run-workers.mjs` runs each job as `claude -p --restricted --permission-mode dontAsk --tools <kind's set> --strict-mcp-config` (flow jobs add a Playwright MCP with `--isolated --storage-state`, checkers add `Bash(<test/type-check prefix>:*)`), writes `status.json` for the pane, and marks a job `isolation-breach` from its init event (hooks, plugin skills, memory, extra tools or MCP servers, a checker test reaching outside the copy). Lane prompts live in `references/` (worker preamble, lanes a–g, React and Vue checklists, checker, 繁體中文 report template without cost). The main session signs in each role through its own Playwright MCP (`storageState`), triages with the project's docs only after findings exist, writes `audit-reports/<runId>/REPORT.md`, and deletes the run directory (it holds live sessions). Verified: `--safe-mode` drops `--mcp-config`, and plain `-p` workers can read any file with Bash, so neither is used
- **e2e-testing** (in `claylee-e2e-testing`) — Playwright E2E testing patterns with 3-level progressive disclosure: SKILL.md (core conventions, ~310 lines) → references/ (13 judgment-based guides) → templates/ (8 deterministic code files) + scripts/ (scaffold.js, generate-report.js). Commands get the skill directory from `${CLAUDE_PLUGIN_ROOT}` (substituted in command and skill bodies, not in references read with Read) and load each reference at the step that needs it

### Commands

E2E Testing (in `claylee-e2e-testing`, all 7 commands):
- `/e2e:analyze` — analyze page structure and build Semantic Element Table
- `/e2e:plan` — generate coverage plan from analysis artifact
- `/e2e:create` — create POM + spec, MCP pre-validation, run tests, MCP debug loop on failure, dual reports
- `/e2e:maintain` — incrementally update tests, run tests, MCP debug loop on failure, dual reports
- `/e2e:run` — run existing tests, classify failures by type (LOCATOR_MISMATCH/TIMING/ENVIRONMENT/NON-RECOVERABLE), suggest next command
- `/e2e:remote` — scaffold Playwright project, MCP explore + auth, run tests, MCP debug loop on failure, dual reports
- `/e2e:record` — record browser actions via codegen, convert to POM + spec, MCP debug loop on failure

## graphify

This project has a graphify knowledge graph at graphify-out/.

Rules:
- Before answering architecture or codebase questions, read graphify-out/GRAPH_REPORT.md for god nodes and community structure
- If graphify-out/wiki/index.md exists, navigate it instead of reading raw files
- After modifying code files in this session, run `python3 -c "from graphify.watch import _rebuild_code; from pathlib import Path; _rebuild_code(Path('.'))"` to keep the graph current

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **my-everything-claude-code** (1333 symbols, 2463 relationships, 54 execution flows).

> Index stale? Run `node .gitnexus/run.cjs analyze --index-only` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? Bootstrap with `npx`, `bunx`, or `pnpm dlx` — e.g. `bunx gitnexus@latest analyze` (npm 11 npx crash; #1939).

## Always Do

- **MUST run impact before editing.** Use `impact({target: "symbolName", direction: "upstream"})` or `node .gitnexus/run.cjs impact "symbolName" --direction upstream --repo .`; report callers, processes, and risk. Never substitute grep for graph analysis.
- **MUST analyze graph changes before committing.** Use `detect_changes({scope: "all"})` (MCP) or `node .gitnexus/run.cjs detect-changes --scope all --repo .` (CLI fallback). `partial: true` or `truncated: true` is not a clean check — a zero means unseen, not unaffected; re-run it. For regression review: `detect_changes({scope: "compare", base_ref: "main"})` or `node .gitnexus/run.cjs detect-changes --scope compare --base-ref "main" --repo .`.
- MUST warn on HIGH/CRITICAL `risk` pre-edit; never use `riskSharedAxes` to waive a HIGH/CRITICAL `risk` warning. Compare File/symbol: MCP File omits axes; Graph-RAG expands File.
- **MUST treat `risk: UNKNOWN` as unresolved, not as low.** An empty caller set is not evidence the symbol is unused — it can also mean the callers are not resolvable by the index (plain-object property access, dynamic dispatch, cross-language calls). `impact` pairs `UNKNOWN` with a `riskNote` saying so. Confirm with a text search before treating the symbol as safe to change or delete; do not proceed on the strength of a zero.
- **MUST use `query({search_query: "concept"})` for concepts/flows, `context({name: "symbolName"})` for a named symbol, or `impact` for blast radius, on read-only callers, dependencies, imports, or execution flow.** Graph first; text search only for empty/`UNKNOWN`/literals.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method before MCP/CLI impact analysis.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis, and never read `UNKNOWN` as an all-clear — it means the walk could not answer, which is the one verdict that requires confirming by other means.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit before MCP/CLI graph change analysis.

## Resources

| Resource | Use for |
| --- | --- |
| `gitnexus://repo/my-everything-claude-code/context` | Codebase overview, check index freshness |
| `gitnexus://repo/my-everything-claude-code/clusters` | All functional areas |
| `gitnexus://repo/my-everything-claude-code/processes` | All execution flows |
| `gitnexus://repo/my-everything-claude-code/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
| --- | --- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
