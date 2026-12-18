# my-everything-claude-code

Personal Claude Code plugin — shared hooks, skills, commands, and agents for all projects.

## Install

This repo is a **Claude Code marketplace** with 5 plugins. Install only the ones you need.

```bash
# Add marketplace
/plugin marketplace add ClayLeee/my-everything-claude-code

# Install plugins individually (pick any subset)
/plugin install claylee-core@my-everything-claude-code
/plugin install claylee-e2e-testing@my-everything-claude-code
/plugin install claylee-openspec@my-everything-claude-code
/plugin install claylee-cicd-watch@my-everything-claude-code
/plugin install claylee-audit@my-everything-claude-code
```

## Plugins

| Plugin | What it provides | When to install |
|---|---|---|
| **claylee-core** | Behavioral contract rule (with a model-routing table) + `implementer` and `verifier` agents on Sonnet + a Stop hook that flags `console.log` in git-changed files + a push-guard mod (opt-in per project) | Always — basic quality safety net |
| **claylee-e2e-testing** | Playwright E2E skill + 7 `/e2e:*` commands (no hooks, on-demand only) | Writing Playwright E2E tests |
| **claylee-openspec** | OpenSpec workflow injection (conditional — only fires when project has `openspec/` dir or `.claude/openspec-enabled` marker) + `retro-doc-sync`, `ship` and `backend-review` skills | Working with OpenSpec-style projects |
| **claylee-cicd-watch** | Pane: the latest commit and pipeline progress of the GitLab projects you add with `/cicd add`. Give each project as its full URL (`https://host/group/project`, optional `@branch`) | Want to watch CI without leaving Claude Code |
| **claylee-audit** | `/claylee-audit:audit [!MR \| #PR \| branch]`: reviewers in restricted `claude -p` sessions that see only a clean copy of the code (no CLAUDE.md, specs, docs, memory, hooks, plugins or git history) cover correctness, security and privacy, performance, architecture, accessibility and copy, tests and dependencies; Playwright workers explore the running site with sessions you sign in by hand; a checker reproduces each finding; the main session then triages against the project's docs into a 繁體中文 report. its progress pane opens with the audit and shows workers and isolation checks live (`/audit-progress` toggles it) | Want an outside review of a Vue/React project or an MR |

## Structure

```
.claude-plugin/
└── marketplace.json              # Lists all 5 plugins
plugins/
├── claylee-core/
│   ├── .claude-plugin/plugin.json
│   ├── agents/                   # implementer, verifier (Sonnet)
│   ├── hooks/hooks.json          # SessionStart + Stop hooks, push-guard.ts module
│   ├── rules/behavioral-contract.md
│   ├── scripts/hooks/            # behavioral-contract injector, console.log check
│   └── tests/                    # push-guard tests (claude plugin test)
├── claylee-e2e-testing/
│   ├── .claude-plugin/plugin.json
│   ├── commands/e2e/             # 7 /e2e:* commands
│   └── skills/e2e-testing/
├── claylee-openspec/
│   ├── .claude-plugin/plugin.json
│   ├── hooks/hooks.json
│   ├── config/                   # OpenSpec workflow docs
│   ├── scripts/hooks/            # SessionStart workflow injector
│   ├── skills/retro-doc-sync/    # backfill specs/docs/tests for merged code
│   ├── skills/ship/              # close out a task: align, archive, push-checks, commit, push
│   └── skills/backend-review/    # frontend impact of a backend MR or new backend commits
├── claylee-cicd-watch/
│   ├── .claude-plugin/plugin.json  # userConfig: pollSeconds
│   ├── hooks/                    # register.tsx, gitlab.ts
│   ├── types/                    # $.state contract
│   └── tests/
└── claylee-audit/
    ├── .claude-plugin/plugin.json
    ├── hooks/                    # register.tsx: /audit-progress pane
    ├── types/                    # $.state contract
    └── skills/audit/             # SKILL.md, scripts/ (export-clean, run-workers), references/ (lanes, frameworks, checker, report)
```

## Development Workflow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            Development Workflow                              │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│  Development Loop                                                            │
│                                                                              │
│  ┌──────────────────────┐    ┌──────────────────────────────────────────┐   │
│  │    Write / Edit      │───▶│  ● console.log check   at end of turn    │   │
│  │        Code          │    │                                          │   │
│  └──────────────────────┘    └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
         │                │                 │                │
   broad search     decided piece    tests / claims      need E2E
         ▼                ▼                 ▼                ▼
   ┌───────────┐   ┌─────────────┐   ┌─────────────┐   ┌───────────┐
   │  Explore  │   │ implementer │   │  verifier   │   │  /e2e:*   │
   │  (Haiku)  │   │  (Sonnet)   │   │  (Sonnet)   │   │ (Sonnet)  │
   └─────┬─────┘   └──────┬──────┘   └──────┬──────┘   └─────┬─────┘
         └────────────────┴────────┬────────┴────────────────┘
                                   │ summaries back to the main session,
                                   ▼ which reviews them and signs off
                        ┌──────────────────────┐
                        │  git commit + push   │
                        └──────────────────────┘
```

## What's Included

### Hooks

| Event | Hook | Description |
|-------|------|-------------|
| SessionStart | behavioral contract (claylee-core) | Inject `rules/behavioral-contract.md`, model-routing table included |
| SessionStart | OpenSpec workflow (claylee-openspec) | Inject the workflow summary when the project has `openspec/` or `.claude/openspec-enabled` |
| Stop | global console.log check | Scan all git-changed files |
| tool.call (mod) | push guard | Deny `git push` until the checks in `.claude/push-checks.json` passed on the pushed tree; `/push-checks` shows status, `/push-checks run` runs them |

### Rules

Injected into every session by a SessionStart hook (provided by **claylee-core**; a plugin's `rules/` directory is not loaded by Claude Code on its own):

- **behavioral-contract** — 5 behavioral norms (Simplicity First, Surgical Changes, Surface Conflicts, Read before Write, Fail Loud) adapted from Karpathy's CLAUDE.md template, plus a model-routing table: judgment stays with the main session, broad searches go to the built-in `Explore` on Haiku, decided implementation to `implementer` and test runs and claim checks to `verifier`

### Agents

Provided by **claylee-core**, called as `claylee-core:<name>`:

- **implementer** (Sonnet) — implements one piece whose behaviour is already decided, test first, touching only the files in its brief; no git history operations
- **verifier** (Sonnet) — runs the commands it is given or checks a stated claim, and reports failures and evidence verbatim, from unpiped output so the exit code is the command's own; its edit tools are removed and its instructions forbid shell writes

`/e2e:*` commands that build or run tests (`analyze`, `create`, `maintain`, `remote`, `run`, and `/e2e:record`'s Phase 2) run on Sonnet; `/e2e:plan` keeps the session's model. Audit review lanes run on Opus, checkers and flows on Sonnet.

### Skills

- **retro-doc-sync** — Backfill OpenSpec specs and tests for an MR, branch or commit range someone already merged, without touching production code
- **ship** — Close out a task in one go: align docs and tests with the code, archive the OpenSpec change, run push-checks (fixing lint/format/type/test failures, up to 3 rounds), commit this session's work split by feature, push, and remove the session's worktrees. Invoking it is the push approval
- **backend-review** — Report what a backend MR, branch or the backend's new commits mean for the frontend (contract changes, affected files and specs, problems in the backend change). Read-only. `watch` mode remembers the last commit seen, for `/loop 1h /backend-review watch`; the backend clone's path lives in the project's `.claude/backend-review.json`
- **audit** (`claylee-audit`) — Isolated review of a whole Vue/React project or one MR/PR. Needs Claude Code with `--restricted` and an OAuth sign-in on the same machine (workers are `claude -p` processes on your account); lane g also needs the Playwright MCP in the session that runs the skill. Per-project settings (`baseUrl`, `targetBranch`, `exclude`, `keep`, `maxParallel`, `model`, `checkerCommands`) live in the project's untracked `.claude/audit.json`; the report goes to `audit-reports/<runId>/REPORT.md`
- **e2e-testing** — Playwright E2E testing patterns, POM examples, flaky test strategies, multi-role auth. Includes scaffold script (BasePage, config, auth, error-utils templates) and report generator script for automated markdown reports

### Commands

- `/e2e:analyze` — Analyze page structure and build Semantic Element Table
- `/e2e:plan` — Generate coverage plan from analysis artifact
- `/e2e:create` — Create POM + spec, MCP pre-validation, run tests, MCP debug loop on failure, generate dual reports
- `/e2e:maintain` — Incrementally update tests from code changes, run tests, MCP debug loop on failure, generate reports
- `/e2e:run` — Run existing tests with error classification, failure-type summary, and next-step suggestions
- `/e2e:remote` — Scaffold Playwright project, explore remote URL via MCP, create and run tests, MCP debug loop on failure
- `/e2e:record` — Record browser actions with Playwright codegen, convert to POM + spec, MCP debug loop on failure

## E2E Testing Workflow

### Mode Overview

| Trigger | Mode | Pipeline |
|---------|------|----------|
| New page needs tests / deep test | **Create** | analyze → plan → create (MCP pre-validation + test run + MCP debug loop) |
| Code changed, update existing tests | **Maintain** | maintain (test run + MCP debug loop) |
| Run existing tests | **Run** | run (classify + suggest next command) |
| Test a remote URL | **Remote** | remote (MCP explore + test run + MCP debug loop) |
| Record browser actions | **Record** | record (codegen → POM + spec + MCP debug loop) |

### Error Handling — MCP Debug Loop

When tests fail with element interaction errors (not found, timeout), commands with code-modification scope use Playwright MCP to diagnose:

```
Test fails → browser_navigate → browser_snapshot → compare locator vs ARIA tree → fix POM/source → retry (max 1)
```

| Error Type | Action | Commands |
|------------|--------|----------|
| LOCATOR_MISMATCH | MCP snapshot → fix data-testid or POM locator → retry | create, maintain, record, remote |
| TIMING | MCP snapshot → add waitFor → retry | create, maintain, record, remote |
| ENVIRONMENT | MCP UI → fix entity state → retry | all (including run) |
| RECOVERABLE | Fix test data → retry | all |
| NON-RECOVERABLE | Report FAIL | all |

`/e2e:run` only classifies and reports — it suggests `/e2e:maintain` for LOCATOR_MISMATCH/TIMING fixes.

### Create Mode — Build New Tests

Step-by-step control (inspect output between steps):

```bash
# Step 1: Analyze page structure, produce Semantic Element Table
/e2e:analyze src/views/projects/ProjectList.vue

# Step 2: Generate coverage plan from analysis artifact
/e2e:plan

# Step 3: Build POM + spec, run tests, generate dual reports
/e2e:create
```

Or let the `e2e-testing` skill auto-dispatch all three commands when you ask Claude to write tests for a page.

### Maintain Mode — Update Existing Tests

```bash
# Auto-detect git diff changes, incrementally update POM + spec
/e2e:maintain

# Or describe changes verbally for the agent to handle
# "I changed the create dialog in ProjectList, update the tests"
```

### Run Mode — Execute Existing Tests

```bash
# Specify a spec file
/e2e:run tests/e2e/projects/project-list.spec.ts

# No argument — lists available specs to choose from
/e2e:run
```

### Remote Mode — Test a Remote URL

```bash
/e2e:remote https://staging.example.com/dashboard
```

### Record Mode — Record Browser Actions

```bash
# Record with codegen, then auto-convert to POM + spec
/e2e:record http://localhost:5173/projects

# Phase 1: Browser opens → user records actions → closes browser
# Phase 2: Auto-assignment → locator transform → code generation → test run → report
```

### Manual Test Execution & Reports

All `/e2e:*` commands set `E2E_REPORT_NAME` automatically. When running tests manually, set it yourself:

```bash
cd app

# Set E2E_REPORT_NAME to generate named reports
E2E_REPORT_NAME=project-list pnpm test:e2e -- tests/e2e/projects/project-list.spec.ts

# Other run options
E2E_REPORT_NAME=project-list pnpm test:e2e -- --headed      # Open browser
pnpm test:e2e:ui                                             # Interactive UI (no report)
pnpm test:e2e:report                                         # View HTML report
```

**Report output paths:**

| Type | Path | Notes |
|------|------|-------|
| Analysis | `playwright/{page-name}/analysis.md` | Page structure analysis from `/e2e:analyze` |
| Coverage Plan | `playwright/{page-name}/coverage-plan.md` | Test coverage plan from `/e2e:plan` |
| HTML Report | `playwright/reports/{page-name}/` | Auto-generated by Playwright; requires `E2E_REPORT_NAME` |
| Markdown Report | `playwright/reports/{page-name}/test-report.md` | Generated by `generate-report.js` in Traditional Chinese |
| Fallback HTML | `playwright/reports/latest/` | Default when `E2E_REPORT_NAME` is not set |

> All paths are relative to the `package.json` directory.

## Credits

Hooks system adapted from [affaan-m/everything-claude-code](https://github.com/affaan-m/everything-claude-code) (MIT License).
