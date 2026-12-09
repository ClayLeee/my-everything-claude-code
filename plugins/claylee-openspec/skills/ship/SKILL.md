---
name: ship
description: Close out the current task in one go - align docs and tests with the code, archive this task's OpenSpec change, run push-checks (fixing what fails), commit this session's work split by feature, push, and clean up. Invoking it is the user's push approval. Use when the user says ship, or asks to align and archive then push what this session changed (「對齊並 archive」「push 你改的部分」「收尾」).
argument-hint: "[change-name]"
---

# ship

The user invoking this skill **is** the push approval of workflow Rule 0, on two conditions: the archive in step 2 succeeds (when there is a change to archive) and push-checks in step 3 pass. Run the steps in order. A step that cannot complete **stops the run**: report what stopped it and what is left, and do nothing after it.

"This session's work" means the files and hunks this session wrote, the OpenSpec change it created or worked in (an argument names it when unclear), and the worktrees and branches it created. Never commit, revert, stash or delete anything else, even when it sits in the same file.

## 1. Align

Read this session's diff (`git diff` plus its untracked files) against the Requirements of every capability it touches in `openspec/specs/` and in this task's change, and against the tests — workflow Phase 6 step 1.

- A doc or test that only lags the code — the behavior is what the user asked for, the text or test just does not say so yet — fix it now (in the change's delta spec, never in `openspec/specs/` by hand).
- A question of whether the behavior should change, a spec/code conflict, or a Requirement whose intent is unclear — **stop and ask**.
- No `openspec/` in the project → align the tests only.

## 2. Archive

Only this task's change; no change → skip (code-only never archives; never create one to have something to archive). Follow workflow Phase 6 step 2:

- Before: every `tasks.md` item is `- [x]` or carries `DEFERRED(<reason>)`. A bare unchecked item → **stop**; do not tick it to get through. No `## RENAMED Requirements`.
- Archive with the opsx archive skill. After: the delta landed in each `openspec/specs/<cap>/spec.md`, `## Purpose` is not `TBD`, `openspec validate --specs --strict` passes.
- A change that is not this session's (another session's work in progress) is never archived here.

## 3. push-checks

If the project has `.claude/push-checks.json`, call the push-checks tool (`mcp__claylee-core__push-checks`; pass `cwd` for a worktree). "No checks needed" (only `skipWhenOnly` paths changed) counts as a pass. No file → skip. The file exists but the tool is unavailable → **stop**.

On failure, fix and call it again, **at most 3 rounds**. Allowed: lint and format fixes, type errors, and failing tests whose cause is in this session's code. Not allowed: changing behavior, weakening or deleting an assertion, skipping a test, touching another session's files. A failure outside those limits, or one still failing after round 3 → **stop** with the failing check's output.

Edit nothing after the last passing run: push-guard records the tree the checks ran on, and any later edit voids the pass.

## 4. Commit, split by feature

Group this session's changes by the feature they serve: one OpenSpec change (its code, tests and docs together), one independent fix, a docs-only alignment, and so on. One commit per group:

- Stage by path, or by hunk when one file holds several groups; never `git add -A` / `git add .`. After staging, check `git diff --cached` holds exactly the group.
- Conventional Commit subject ≤72 chars; the body says what changed and why; `OpenSpec: <change>` when the group has one.
- Order the commits so none depends on a later one (each leaves the tree consistent).
- Nothing of this session's left to commit (already pushed) → no empty commit; say so.

## 5. Push

`git push` to the current branch's upstream (a worktree branch → its own upstream; ask if it has none). A push-guard denial → **stop** and report it; never bypass the guard. Do not wait for or report the CI pipeline.

## 6. Clean up

Remove the worktrees and branches this session created that the pushed work no longer needs (`git worktree remove`, `git branch -d`). Anything holding uncommitted work, or not created by this session, stays; list it in the report.

## 7. Report

- Commits: short sha + subject, in push order.
- What steps 1 and 3 fixed.
- Steps skipped, and why.
- **L2 未驗** items from Phase 5, with the manual steps.
- What was left in place in step 6.

If the run stopped, the report says at which step, why, and what is still to do; nothing after that step ran.
