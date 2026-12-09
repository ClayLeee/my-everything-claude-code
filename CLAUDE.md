# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**my-everything-claude-code** is a Claude Code **marketplace** containing 7 separately-installable plugins. It is NOT a typical application — it is a plugin distribution repository.

The 7 plugins:
- **claylee-core** — behavioral contract rule + console.log check + push-guard mod
- **claylee-e2e-testing** — Playwright E2E skill + `/e2e:*` commands
- **claylee-code-quality-agents** — 4 sub-agents for code review / build fixes / security / dead code
- **claylee-openspec** — OpenSpec workflow injection (conditional on `openspec/` dir) + `retro-doc-sync`, `ship` and `backend-review` skills
- **claylee-alien-defense** — pixel-art pane mod (`/alien`): alien vs creatures, OpenSpec stage as the planet's day
- **cicd-watch** — GitLab commit + pipeline pane mod (`/cicd`)
- **prompt-nav** — prompt history pane + band mod (`/prompts`)

Install (pick any subset):
```bash
/plugin marketplace add ClayLeee/my-everything-claude-code
/plugin install claylee-core@my-everything-claude-code
/plugin install claylee-e2e-testing@my-everything-claude-code
/plugin install claylee-code-quality-agents@my-everything-claude-code
/plugin install claylee-openspec@my-everything-claude-code
/plugin install claylee-alien-defense@my-everything-claude-code
/plugin install cicd-watch@my-everything-claude-code
/plugin install prompt-nav@my-everything-claude-code
```

## Architecture

### Marketplace + Plugin Structure

The repo is a Claude Code marketplace defined by `.claude-plugin/marketplace.json`, which lists 7 plugins under `plugins/`. Each plugin has its own `.claude-plugin/plugin.json` manifest, and (where applicable) its own `hooks/hooks.json` for event-driven automation. Component directories (`commands/`, `agents/`, `skills/`, `rules/`, `scripts/`) live inside each plugin.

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

**claylee-alien-defense** — `hooks/register.tsx`: a pane drawn with the samurai-dojo pixel engine copied into `hooks/shared/` (MIT, license kept there; do not edit it beyond what the game needs). `sim/world.ts` is the game state (alien state machine, monsters, boss, effects); `draw/` paints it; `art/` holds the sprites as character maps. Each tool call spawns a creature that dies when the call ends (a failed call costs a second shot); `kindFor` picks it from whole words of the tool's own name (an MCP tool's last `__` segment, split at camel case, `_` and `-`, so `set_target` holds no "get"), and the log names the tool by that short name: reading or searching brings an eye worm, writing a slime, agents/skills/other MCP tools a moth, running commands a squid, anything else takes turns. `AskUserQuestion` and `ExitPlanMode` bring no creature: they last as long as the person takes to answer, so the alien gets up and waits with a question mark beside its head (a permission ask is left out, since `tool.check` sees it before the mode settles it). Kills within `COMBO_MS` of each other chain into a combo: from the second, a "×N" pops over the kill and the log line ends in "· N 連擊". Bosses go by plain names (`BOSS_TITLES`), with no stage words in them. `openspec.ts` polls `openspec/changes/` every 3 s: no active change is free mode (night patrol); otherwise the stages follow the workflow: dawn until the change's four OpenSpec files exist (proposal, design, a delta spec, tasks; Superpowers docs do not count), noon while no box is ticked (building), dusk once one is (acceptance), night when every box is ticked or marked `DEFERRED(…)`. Every stage left behind summons its boss, so a poll that skips stages (boxes ticked in one go) or an archive before night queues one boss per stage passed; going back a stage summons none. A boss summoned while another is still on the field, dying included, waits its turn (`world.bossQueue()`). With nothing to fight the alien sleeps in a sleeping bag, lifts a barbell or flexes; idle poses need a prop or a silhouette that reads at this size. Each routine is a keyframe timeline in `sim/routines.ts` (pure functions of `activityMs`), which the scene reads for the frame and the world for effects on keyframe edges, and one cycle fits inside an idle spell (9–15 s): sleep breathes in short and out long, the snot bubble swelling on the out-breath and popping on the second, then rolls over to show the back of its head (Z's on each out-breath); the lift is three reps of dip, a slow trembling press past the brow, a bar-bending lockout (sweat), a quicker lowering, then the bar set down while it pants; flexing runs front double biceps, right and left side poses, each breathing in, snapping up, trembling under tension (sparkle) and letting go. `replaceRows` ignores a row it can't match, so a test checks every variant differs from its base. The pane is 8 rows like dojo above the prompt and 14 rows when docked with room (`tallRows` in the copied `stage.tsx`); sprites are at most 14 px tall so both fit, and the tall layout spends its extra height on sky and scenery (`floorOf(height)` puts the ground). Sprites use a dark outline plus light/base/dark tones. The sprite maps draw the antenna over the head in pink (`a` tip over `A` stalk); `parse` in `art/alien.ts` turns it green (`greenAntenna`, rows above the head's outline only, since `a` also paints the gun's emitter). The maps also still draw white eyes with a black pupil (`w`/`k`); `grayEyes` in the same `parse` turns each 2×2 eye gray (`e`), the pupil's cell darker (`E`) so the gaze still reads, and leaves the grin's white teeth alone. The gun's energy cell and the laser (beam, muzzle flash, hit burst, emitter tip) are orange-red. The ray gun is drawn in the standing sprite, and `drawGun` repaints its energy cell and tip by state (`GUN_CELLS`/`GUN_TIP` in `art/alien.ts`): a slow pulse when ready, white while aiming, draining as the beam runs, then refilling while the tip cools from orange and smoke rises. A landed shot holds the whole scene for a beat (`freezeMs`, checked again after `advanceAlien` so the target stops before it is thrown back), and knockback eases out over `KNOCKBACK_MS`. Creatures step out of a portal at the right edge; a kill still waiting off-field (`overflow`) flashes far off past it. A boss in its fight spits orbs that hurt the alien (red blink, small shake). Waking from sleep hops out of the bag, which stays on the ground and fades. A turn is cheered only when it brought kills. Each stage paints a dithered sky gradient (`skyTop`/`skyBottom`) and its own sun from `drawSun` in `draw/sky.ts`: big and soft on the ridge at dawn, small with flickering rays at noon, sinking in synthwave bands at dusk; the night stage keeps patrol's sky and differs by its ground (`tests/scene.test.ts` checks both). In free mode a UFO, comet or satellite crosses the night sky every 10–22 s (`advanceFlyers`; in the tall pane below the planet). Kills count for the session only: `session.start` (a restart), `session.end` with reason `clear` (a `/clear` fires no `session.start`) and `/alien reset` clear them, and the old `lifetimeKills` store key is deleted. `/alien stats` puts up a board: the total counts up, then each creature's sprite (and a skull for bosses) with its count; the stage's `command.actions` answers `stats` and `reset`. Meanwhile the UFO visits (`statsPose` in `sim/routines.ts`, keyed to `STATS_*`; the boss line stays up `STATS_FINALE_MS` longer for the finale): it drops in straight over the alien, who looks up and waves; it bobs, opens its belly hatch from the middle out, the beam reaches the ground, and the alien sways up it into the hatch (drawn only below the hatch, so it disappears inside rather than over the hull). Aboard, the UFO's lights flash white as each board line comes up; the boss line keeps them flashing and fires two fireworks into the gap between the UFO and the board (`drawFirework`); then the hatch pops open, the alien is shot back down to where it stood and lands crouched (dust, and the scene holds for `HIT_STOP_MS`), and the UFO closes up and leaves as the board fades. A new session (`classic.SessionStart` from a launch, a resume or a `/clear`, never a compaction or a plugin reload) plays the same visit the other way (`arrivePose`, `world.arriveByUfo()`): the UFO brings the alien down its beam and leaves, and creatures that turn up meanwhile wait for it to land. Both draw the one UFO (`VISIT_UFO_ROWS` in `art/flyers.ts`, a size up from the one crossing the night sky) through `visitOf`/`visitLayout` in `draw/scene.ts`: the beam under the alien, the UFO over it. `visitLayout` hangs the UFO straight over the alien's head, as high as the pane lets it, so in the short pane it is above the top edge: only the beam and the alien riding it show, and there are no fireworks. The line under the scene wraps rather than truncates (the pane asks for one spare row inline, and docked the log gives up rows to it); it starts with what the alien is doing now (`world.action()`: asleep, lifting, flexing, fighting n creatures, the boss fight with its HP, cheering, on guard), and the log records each event as it happens: the alien getting up to fight, every kill with the tool that brought it, failures, bosses, stage changes. To check colors, dump `world.frame()` pixels from a throwaway test and convert them to PNG outside the repo (a test can import only `claude-code` and relative files, so print the pixels as JSON with `console.log` and pick them out of `claude plugin test`'s output). `/alien on|off|stats|reset`; it shares `~/.claude/mods/active-game` with samurai-dojo, so only one of the two panes shows at a time.

**cicd-watch** — `hooks/register.tsx` + `hooks/gitlab.ts`: a pane of GitLab projects added with `/cicd add <url>` (the full `https://host/group/project` URL only, optional `@branch`), each card the latest commit and pipeline progress, polled every `pollSeconds`. The API token comes from `git credential fill` for the host, never from config. There is no default host: anything but a full URL is refused, so no host lives in config. Keeps a project list per workspace in `$.store` under `projects:<git repo root>` (`storeKeyFor` normalizes the path; the old shared `projects` key is deleted, not migrated, so every workspace starts empty), so only the workspace that added a project polls it and shows it in the pane and status line; its `$.state` contract is `types/index.d.ts`. Keep company hosts out of the repo.

**prompt-nav** — `hooks/register.tsx` + `hooks/prompts.ts`: a `/prompts` pane to search and jump to the prompts sent, and an `AbovePrompt` band naming the prompt the transcript is at. The list is built from `$.session.messages()`; `typedPrompt()` drops rows the person did not type (commands, reminders, interruptions). A prompt sent while Claude was working is no user row of its own: it rides in the next tool-result message as a "new message while you were working" notice (door `attachment` in `session.append`), and `midTurnPrompts()` takes it from there, and only there, from such messages. The band names the topmost prompt whose `UserMessage` row reports itself on screen (`onScreen`, via `pick`); a row only reports when drawn and at the viewport's edges on a scroll, so one pushed off by a burst of output or unmounted can stay "on screen" for good. Sending a prompt, typed or mid-turn, therefore clears what is on screen and puts the band on the newest prompt, and the rows still in view report again. The pane draws every prompt, the one it is at in full in a box above the list, so the tree outgrows the pane and the arrow keys scroll it; `/prompts` scrolls the current prompt to the middle as it opens (`$.ui.scroll`, a convenience the pane opens without where it fails). Row ids for jumping come from `UserMessage` renders, `session.append`, and `hooks/transcript.py` (reads the transcript JSONL, `queued_command` attachments included) on session start and `/prompts reload`.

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
- User-facing output (code-review agent, command descriptions): 繁體中文
- Skill YAML frontmatter: English

## Key Components

### Rules (in `claylee-core`)

Injected into every session by the plugin's SessionStart hook (a plugin's `rules/` directory is not loaded by Claude Code on its own):
- **behavioral-contract** — 5 behavioral norms (Simplicity First, Surgical Changes, Surface Conflicts, Read before Write, Fail Loud) adapted from Karpathy's CLAUDE.md template

### Agents (in `claylee-code-quality-agents`)

All agents output in 繁體中文.

- **code-review** — Reviews code quality across four pillars: duplicate elimination, code optimization, project standard compliance, comment hygiene
- **build-error-resolver** — Fixes build/type errors with minimal changes. No refactoring — just get the build passing
- **security-reviewer** — Frontend security audit: XSS (`v-html`, `innerHTML`), token handling, input validation, dependency vulnerabilities, secrets detection
- **refactor-cleaner** — Dead code cleanup using `knip`/`depcheck`/`ts-prune`. Categorizes findings by risk (SAFE/CAREFUL/RISKY), removes in safe order with verification after each batch

### Skills

- **retro-doc-sync** (in `claylee-openspec`) — backfills OpenSpec specs, Superpowers docs and characterization tests for code already merged or pushed (an MR, a branch, a range), without touching production code. `scripts/triage.mjs <range> [repo]` does the deterministic first pass (commit types, `specFlag`, `testGaps`) so the model only judges what it flags; judge per range, not per commit, since a `feat:` is often followed by its `docs(openspec):` commit
- **ship** (in `claylee-openspec`) — the user's one-word close-out and push approval (workflow Rule 0): align → archive → push-checks (auto-fix ≤3 rounds, no behavior change) → commits split by feature → push → remove the session's worktrees/branches → report. Markdown only; it leans on the push-checks tool from claylee-core and stops rather than bypass push-guard. No pipeline wait
- **backend-review** (in `claylee-openspec`) — report-only frontend impact of a backend MR (`!N`), branch, range, or `watch [branch]` (new commits since `lastSeen`, one-line answer when there are none, so `/loop` stays cheap). Reads the backend clone with `git -C` on refs only (fetch, log, diff; never checkout). The clone's path, branch and `lastSeen` live in the project's per-machine `.claude/backend-review.json`, so no company path or host enters this repo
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

This project is indexed by GitNexus as **my-everything-claude-code** (1801 symbols, 3747 relationships, 87 execution flows).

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
