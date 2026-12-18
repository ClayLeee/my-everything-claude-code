---
name: audit
description: Use when the user asks to audit, review or find problems across a whole frontend project (React or Vue) or one merge/pull request with reviewers that do not see the project's docs, specs or history — 「審查整個專案」「幫我找專案的問題」「用隔離的方式 review MR」「audit !123」 — or wants exploratory Playwright testing of the running site with their own logins as part of that review.
argument-hint: "[!MR | #PR | branch | a..b] [--lanes abcdefg] [--no-flows] [--no-check]"
---

# audit

Finds problems with workers that know nothing about the project except its code (or, for the browser lane, its running site). This session plans, signs in, and triages; it never finds problems itself. Its project knowledge enters only at triage, after the findings are fixed in writing.

`$SKILL` below is `${CLAUDE_PLUGIN_ROOT}/skills/audit`. Talk to the user in 繁體中文; the report is in 繁體中文.

## Lanes

| Letter | Lane id | Kind | Sees |
|---|---|---|---|
| a | `a-correctness` | review | code |
| b | `b-security-privacy` | review | code |
| c | `c-performance` | review | code |
| d | `d-architecture-quality` | review | code |
| e | `e-accessibility-copy` | review | code |
| f | `f-tests-dependencies` | review | code |
| g | `g-user-flows` | flow | the running site, through Playwright |

Default: all seven. `--lanes abe` picks some; `--no-flows` drops g; `--no-check` skips verification.

## How isolation is enforced

| Layer | Mechanism |
|---|---|
| Nothing injected | Every worker is `claude -p --restricted`: no CLAUDE.md, memory, hooks, plugins, plugin skills, user settings or MCP servers beyond the one Playwright server a flow worker gets |
| Nothing readable | `--restricted` confines file tools to the working directory; `--tools` lists only the tools the kind needs; `--permission-mode dontAsk` denies every command not on the allowlist (checkers: the test runner and type checker only) |
| Nothing in the copy | `export-clean.mjs` exports a commit with `git checkout-index` (no `.git`, so no commit messages) and deletes docs, specs, agent instruction files and every `.md`; a merge request's description is never fetched; the run directory has a neutral name |
| Checked every run | `run-workers.mjs` reads each worker's init event and marks the job `isolation-breach` (and discards its output) if any hook ran, a plugin skill or memory loaded, an unexpected tool or MCP server appeared, or a checker's test reached outside the copy |

Residual risk, said in the report when it applies: a checker's test file could still read outside the copy in a way the scan's patterns miss.

Anything you put in a job's `notes`, `persona` or `routes` reaches the worker. Put routing facts there (paths, page names, role names), never what the docs or specs say the code should do.

## 1. Configure

Read `<project>/.claude/audit.json` if it exists:

```json
{
  "baseUrl": "https://staging.example.com",
  "targetBranch": "develop",
  "maxParallel": 3,
  "model": null,
  "exclude": ["src/generated"],
  "keep": [],
  "checkerCommands": null
}
```

All fields are optional. Each job kind has its own model: review lanes run on `opus` (finding non-obvious problems), checkers and flows on `sonnet` (reproducing a stated finding, driving the browser); a job's own `model` wins, then `model` here, which overrides every kind. `exclude` drops more paths from the copy; `keep` saves paths the export would strip, for a project whose `.md` files are source (a VitePress or Docusaurus site); `checkerCommands` replaces the detected test and type-check commands (each one a command prefix the checker may run). `baseUrl` is needed only for lane g: if it is missing and lane g runs, ask the user for it, then write the file. The file is per machine: make sure `.claude/audit.json` is ignored by git (`git check-ignore`), and add it to `.git/info/exclude` if not.

## 2. Export the clean copy

```bash
node "$SKILL/scripts/export-clean.mjs" [<!N | #N | branch | a..b>] --repo "<project root>"
```

It prints the run's meta (also saved as `<runDir>/meta.json`): `runDir`, `ws` (the copy, every review worker's working directory), detected `stack` (package manager, React and/or Vue, test runner, router, i18n, read from every `package.json` two levels deep, so a monorepo's apps count), source `inventory`, for a change review the `changes` count, and `warnings`. Tell the user any warning (uncommitted changes are not audited: only `HEAD` is).

If `stack.auditCommand` is set, run it with the copy as working directory and save its output as `<ws>/.audit-input/dependency-audit.json`; skip silently if it fails.

## 3. Plan the review jobs

Write `<runDir>/jobs-review.json`, an array of jobs:

```json
[
  { "id": "a-correctness", "kind": "review", "lane": "a-correctness" },
  { "id": "b-src-features", "kind": "review", "lane": "b-security-privacy", "focus": ["src/features"] }
]
```

- Change review: one job per lane, no `focus` (reviewers start from `CHANGES.patch`).
- Whole project with `inventory.total` ≤ 300 source files: one job per lane.
- Larger: per lane, split `inventory.groups` into chunks of about 150 files and give each chunk's paths as `focus`; id `<letter>-<chunk>`.

Before launching, tell the user the job count, that each job is a full Claude session on their account (usage grows with the code base), and ask to go ahead.

## 4. Sign in for lane g

Skip when lane g is off or this session has no Playwright MCP tools (say so).

1. Find which roles the site distinguishes from the project's router guards and role checks (you may read the project for this: it is routing, not reviewing). Always include an anonymous visitor.
2. Confirm the base URL and the role list with the user in one message. Never run against production unless the user says so for this run.
3. Read how the site keeps a session before saving any (routing, not reviewing): an idle sign-out timer (a last-activity time in `localStorage` signs a stale saved session out on load), and where the active role or profile lives. A saved session holds cookies and `localStorage`, not `sessionStorage`.
4. Put the flow jobs in their own file, `jobs-flow.json`, and sign in only when it is about to run: a session saved before a long review batch is often expired by the time its flow starts. For each role:
   - `browser_navigate` to the base URL, then ask the user: 「請在開啟的瀏覽器登入〈角色〉的帳號，完成後回覆我」. Wait for the reply. Never type credentials yourself.
   - Save the session with `browser_run_code_unsafe`, keeping only the site's host and its sign-in provider's host (the browser profile may hold the user's other sites, which must not reach a worker). The fresh context also proves the saved session still signs in:

     ```js
     async (page) => {
       const hosts = ["<site host>", "<sign-in host>"];
       const mine = (h) => hosts.some((x) => h === x || h.endsWith("." + x));
       const s = await page.context().storageState();
       s.cookies = s.cookies.filter((c) => mine(c.domain.replace(/^\./, "")));
       s.origins = s.origins.filter((o) => mine(new URL(o.origin).hostname));
       const ctx = await page.context().browser().newContext({ storageState: s });
       await ctx.storageState({ path: "<runDir>/logins/<role>.json" });
       const p = await ctx.newPage();
       await p.goto("<a page only this role can open>");
       await p.waitForTimeout(5000);
       const url = p.url();
       await ctx.close();
       return url;
     }
     ```

     If the returned URL is a sign-in page, the session does not survive being saved: tell the user and drop that role's job.
   - Clear only those hosts before the next role, never the whole browser: `async (page) => { for (const domain of ["<site host>", "<sign-in host>"]) await page.context().clearCookies({ domain }); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); }`
   - One account that holds several roles needs one saved session, not one per role, when the role is picked in the site: give each role's job the same `storageState` and say in its `notes` which page switches the role (a routing fact), since a role kept in `sessionStorage` is not carried.
5. One flow job per role:

```json
{ "id": "g-admin", "kind": "flow", "role": "administrator account", "persona": "a busy back-office admin processing orders", "storageState": "logins/admin.json", "routes": ["/admin/orders", "/admin/users"] }
```

The anonymous job has no `storageState`. In a change review, `routes` are the pages the changed files render. Run `jobs-flow.json` (step 5) as soon as the last role is saved; if a flow worker still reports a login wall for a role it had a session for, tell the user the site keeps its session where a saved state cannot carry it.

## 5. Run

```bash
node "$SKILL/scripts/run-workers.mjs" --run-dir "<runDir>" --jobs jobs-review.json
```

Run it in the background and wait for it to finish; do not poll. Run `jobs-flow.json` the same way right after its sign-ins (step 4), alongside the review batch if that is still going. Flow workers open browser windows the user can watch. The progress pane opened when this skill started; the user toggles it with `/audit-progress`. If the pane shows STOPPED, the runner was interrupted: jobs marked `stopped` or `skipped` have no findings, so rerun them in a new jobs file rather than reporting the batch as complete.

Afterwards read `<runDir>/summary-jobs-review.json` and each `<runDir>/findings/<id>.json` (`status`, `isolation`, `output`). `isolation-breach` results are excluded and reported. Offer one rerun for `error`, `timeout` or `unparsed` jobs through a new jobs file holding only those.

## 6. Check

Skip with `--no-check`.

1. Install dependencies in the copy with `stack.installCommand`, working directory `<ws>/<stack.root>` (the folder holding the lockfile: the copy's root, or an app folder such as `app/` in a monorepo; checkers run there too and see only that folder). If the lockfile is out of date, retry without the frozen flag; if it still fails, run the checkers anyway: they fall back to reading code.
2. For each review job with findings, write its `output.findings` array to `<runDir>/check-input/<job id>.json` and add `{ "id": "check-<job id>", "kind": "check", "findingsFile": "check-input/<job id>.json" }` to `<runDir>/jobs-check.json`. Lane g findings are observed, not checked.
3. Run `run-workers.mjs` with `--jobs jobs-check.json`, in the background.

## 7. Triage

Now, and only now, bring in what the project knows. For every finding with its verdict:

| Status | Only when |
|---|---|
| `new` | none of the below holds |
| `known` | an open issue, an unarchived spec change or a recorded decision already names it: cite it |
| `by-design` | a spec, doc or issue states the behaviour as intended: cite the line. Looking intentional is not a source; it stays `new` with a note |
| `fixed` | a commit after the audited one changes the cited lines so the defect is gone: cite the commit |
| `false-positive` | the checker said so, or you found code that contradicts the evidence: cite it |
| `unverified` | the checker said `unproven` and nothing above applies |

Sources to search, whichever the project has: agent instruction files (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, …), spec and decision folders (`openspec/`, `docs/`, `adr/`, …), the README, this session's memory, `git log`/`git blame` on the cited lines, and the issue tracker if a tool reaches it (GitLab or GitHub). Merge duplicates across lanes (same location and cause) and keep every lane id. Every finding ends in exactly one status, and every status but `new` has a citation.

## 8. Report and clean up

1. Write `<project>/audit-reports/<runId>/REPORT.md` following `$SKILL/references/report-template.md`, and copy `<runDir>/findings/*.json` beside it. If `audit-reports/` is not ignored by git, tell the user and suggest ignoring it (the next export strips it anyway).
2. Delete `<runDir>`: it holds the saved sessions (live login tokens) and a full copy of the code.
3. Tell the user the report path, the counts by status and severity, and the top findings. Do not commit the report, open issues or fix anything unless asked.

## Common mistakes

- Reading the findings and fixing code before triage and the report are done.
- Writing doc or spec content into a job's `notes` "to help" a worker: that undoes the isolation.
- Fetching or quoting a merge request's description, title or commit messages for the workers.
- Marking a finding `by-design` because it seems deliberate, with no written source.
- Leaving `<runDir>` behind with saved logins in it.
