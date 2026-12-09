---
name: backend-review
description: Read a backend merge request, branch or the backend's new commits and report what the frontend has to change - API contract changes, affected frontend files and OpenSpec capabilities, and problems in the backend change itself. Report only; changes nothing. Use when the user asks to look at a backend MR/PR or backend commits for frontend impact (「看後端 MR 前端要改什麼」「後端有沒有更新」), and with /loop to watch the backend (`/loop 1h /backend-review watch`).
argument-hint: "<!MR-number | #PR-number | branch | a..b | watch [branch]>"
---

# backend-review

Reads a change in the backend repository and reports its impact on this (frontend) project. **Read-only on both sides**: no edit, commit, checkout or stash in either repo, and no OpenSpec change. What to do about the report is the user's call; real work then goes through the normal workflow (Phase 0).

## 1. Find the backend repository

Read `.claude/backend-review.json` in this project:

```json
{ "repo": "<absolute path to the local backend clone>", "branch": "develop" }
```

Missing → ask the user for the clone's path and the branch to compare against, write the file (it is per machine; it belongs in `.git/info/exclude` or `.gitignore` like `.claude/push-checks.json`), and go on. Every git command below runs as `git -C <repo> …` and touches only refs: never `checkout`, `pull`, `reset` or `stash` there — the user may have work in that clone.

## 2. Resolve the range

Fetch first: `git -C <repo> fetch origin`.

| Argument | Range |
|---|---|
| `!85` (GitLab MR) | `git -C <repo> fetch origin merge-requests/85/head`, then `$(git -C <repo> merge-base origin/<branch> FETCH_HEAD)..FETCH_HEAD` |
| `#85` (GitHub PR) | `git -C <repo> fetch origin pull/85/head`, then the same |
| a branch | `$(git -C <repo> merge-base origin/<branch> origin/<that branch>)..origin/<that branch>` |
| `a..b` | as given |
| `watch [branch]` | see step 3 |

`<branch>` is the config's `branch` unless the MR targets another.

## 3. watch mode

For use under `/loop`. The config keeps `lastSeen` (a commit sha) per watched branch:

- No `lastSeen` for the branch → record `origin/<branch>`'s sha, reply one line (「開始監看 <branch>，目前在 <short sha>」) and stop.
- `origin/<branch>` equals `lastSeen` → reply one line (「後端 <branch> 沒有新 commit」) and stop. Nothing else: this runs every interval.
- Otherwise the range is `lastSeen..origin/<branch>`; run steps 4–5, then write the new sha to `lastSeen`.

## 4. Analyse

1. `git -C <repo> log --oneline <range>` and `git -C <repo> diff --stat <range>`.
2. Pick out the API surface in the diff: route definitions (path, method), request and response schemas and their fields (names, types, optional/required, defaults, aliases), enums and their values, error codes and messages, auth / permission dependencies, pagination and envelope shape, and migrations that change what a field can hold. Internal changes (refactors, tests, logging) are listed in one line, not analysed.
3. For each surface change, find where the frontend touches it: search this project for the endpoint path, the schema and field names, enum values and error codes (its API layer, types, forms, i18n keys for error messages). Read the code that uses it before judging.
4. Find the OpenSpec capabilities whose Requirements describe the affected behaviour (`openspec/specs/*/spec.md`), if the project has `openspec/`.
5. Read the backend change itself for problems a frontend caller would hit: breaking changes without a version or migration path, a field renamed in one schema but not another, validation that contradicts the documented contract, missing error codes, inconsistent naming. Only report what the diff shows; mark guesses as guesses.

## 5. Report

In 繁體中文, in this order:

1. **一句話結論**: whether the frontend has to change, and how much.
2. **前端需要調整**: a table — backend change (file:line or endpoint) | affected frontend files | what has to change | breaking now or only when the frontend adopts it.
3. **受影響的 OpenSpec capability**: which spec Requirements no longer describe the behaviour.
4. **後端潛在問題**: with file:line, and whether to raise it with the backend team.
5. **不需處理**: backend changes with no frontend impact, one line each.

End there. Do not start the frontend change; if the user wants it, it starts at workflow Phase 0.
