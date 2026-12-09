import type { EngineInterface, Register, ToolCallResult } from "claude-code";

type $ = EngineInterface;
type Passed = Record<string, string>;
type Denied = { deny: string };

const CONFIG = ".claude/push-checks.json";
const PUSH = /(?:^|[;&|(\n])\s*git(?:\s+-C\s+("[^"]+"|'[^']+'|\S+))?\s+push\b/;
const RUN_TIMEOUT_MS = 600_000;
const TOOL = "push-checks";
const TOOL_ID = "mcp__claylee-core__push-checks";
const TAIL_LINES = 15;

async function git(
  $: $,
  cwd: string,
  args: string[],
  init: { env?: Record<string, string>; stdin?: string } = {},
): Promise<string | null> {
  try {
    const ran = await $.process.run(["git", ...args], { cwd, ...init });
    return ran.exitCode === 0 ? ran.stdout.trim() : null;
  } catch {
    return null;
  }
}

type Plan = { checks: string[]; skipped: string[] };

const globRegExp = (glob: string) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0000/g, ".*")}$`,
  );

// The checks this branch must pass. expectedFailures maps branch globs to checks known to fail
// there (a branch depending on an unpublished package); on a matching branch they are not run
// and not required.
async function planOf($: $, top: string): Promise<Plan | null> {
  let parsed: { checks?: unknown; expectedFailures?: unknown };
  try {
    parsed = JSON.parse(await $.fs.read(`${top}/${CONFIG}`)) as typeof parsed;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.checks)) return null;
  const checks = parsed.checks.map(String);
  const expected =
    parsed.expectedFailures && typeof parsed.expectedFailures === "object"
      ? Object.entries(parsed.expectedFailures as Record<string, unknown>)
      : [];
  if (expected.length === 0) return { checks, skipped: [] };
  const branch = await git($, top, ["branch", "--show-current"]);
  const skipped = expected
    .filter(([pattern, list]) => branch && Array.isArray(list) && globRegExp(pattern).test(branch))
    .flatMap(([, list]) => (list as unknown[]).map(String))
    .filter((check) => checks.includes(check));
  return { checks: checks.filter((check) => !skipped.includes(check)), skipped };
}

async function skipsOf($: $, top: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await $.fs.read(`${top}/${CONFIG}`)) as { skipWhenOnly?: unknown };
    return Array.isArray(parsed.skipWhenOnly) ? parsed.skipWhenOnly.map(String) : [];
  } catch {
    return [];
  }
}

// When every file that differs from the upstream matches skipWhenOnly, no check can come out
// differently, so none has to run. No upstream (a new branch) means checks. The push is judged by
// its commits; the tool runs before the commit, so it also counts uncommitted and untracked files.
async function onlySkippable($: $, top: string, uncommitted: boolean): Promise<boolean> {
  const skips = await skipsOf($, top);
  if (skips.length === 0) return false;
  const paths = ["--", ".", ...skips.map((pattern) => `:(exclude,glob)${pattern}`)];
  const changed = await git($, top, [
    "diff",
    "--name-only",
    "@{upstream}",
    ...(uncommitted ? [] : ["HEAD"]),
    ...paths,
  ]);
  if (changed !== "" || !uncommitted) return changed === "";
  return (await git($, top, ["ls-files", "--others", "--exclude-standard", ...paths])) === "";
}

// The tree a commit of everything would have. `git stash create` leaves untracked files out, so a
// check run before `git add` of a new file would never match the commit that adds it; they are
// added on top in a scratch index, which leaves the real one alone and hashes only those files.
async function workTree($: $, top: string): Promise<string | null> {
  const stash = await git($, top, ["stash", "create"]);
  const tracked = await git($, top, ["rev-parse", `${stash || "HEAD"}^{tree}`]);
  const untracked = await git($, top, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!tracked || !untracked) return tracked;
  const gitDir = await git($, top, ["rev-parse", "--absolute-git-dir"]);
  if (!gitDir) return null;
  const env = { GIT_INDEX_FILE: `${gitDir}/push-guard.index` };
  if ((await git($, top, ["read-tree", tracked], { env })) === null) return null;
  const add = ["add", "--pathspec-from-file=-", "--pathspec-file-nul"];
  if ((await git($, top, add, { env, stdin: untracked })) === null) return null;
  return git($, top, ["write-tree"], { env });
}

const storeKey = (top: string) => `passed:${top}`;

async function passedOf($: $, top: string): Promise<Passed> {
  return ((await $.store.get(storeKey(top))) as Passed | undefined) ?? {};
}

// Each passing tree remembers the upstream commit it was checked against, so a later pull can be
// told apart from an edit.
const basesKey = (top: string) => `bases:${top}`;

async function recordPass($: $, top: string, tree: string, checks: string[]): Promise<void> {
  const passed = await passedOf($, top);
  for (const check of checks) passed[check] = tree;
  await $.store.set(storeKey(top), passed);
  const upstream = await git($, top, ["rev-parse", "@{upstream}"]);
  if (!upstream) return;
  const bases = ((await $.store.get(basesKey(top))) as Record<string, string> | undefined) ?? {};
  bases[tree] = upstream;
  await $.store.set(basesKey(top), bases);
}

const fileList = (text: string) => text.split("\n").filter(Boolean);

// A pull after the checks moves only the base: the pass still counts when the upstream commits it
// brought touch none of this session's files and those files are exactly as they were checked.
// How the two combine is left to CI.
async function rebasedPass($: $, top: string, passed: Passed, missing: string[]) {
  const upstream = await git($, top, ["rev-parse", "@{upstream}"]);
  if (!upstream) return false;
  const bases = ((await $.store.get(basesKey(top))) as Record<string, string> | undefined) ?? {};
  for (const tree of new Set(missing.map((check) => passed[check]))) {
    const base = tree ? bases[tree] : undefined;
    if (!tree || !base || base === upstream) return false;
    if ((await git($, top, ["merge-base", "--is-ancestor", base, upstream])) === null) return false;
    if ((await git($, top, ["merge-base", "--is-ancestor", upstream, "HEAD"])) === null)
      return false;
    const own = await git($, top, ["diff", "--name-only", upstream, "HEAD"]);
    const theirs = await git($, top, ["diff", "--name-only", base, upstream]);
    if (own === null || theirs === null) return false;
    const ownFiles = fileList(own);
    const theirFiles = fileList(theirs);
    if (ownFiles.some((file) => theirFiles.includes(file))) return false;
    if (ownFiles.length > 0) {
      const changed = await git($, top, ["diff", "--name-only", tree, "HEAD", "--", ...ownFiles]);
      if (changed !== "") return false;
    }
  }
  return true;
}

// A check counts as a whole && part, or (where pipefail can be set) as the first stage of a pipe.
function ranChecks(command: string, checks: string[], pipes: boolean): string[] {
  if (/;|\|\|/.test(command) || (!pipes && command.includes("|"))) return [];
  const parts = command.split("&&").map((part) =>
    (part.split("|")[0] ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/ 2>&1$/, ""),
  );
  return checks.filter((check) => parts.includes(check));
}

function unquote(path: string): string {
  return path
    .replace(/^["']|["']$/g, "")
    .replace(/^\/([a-zA-Z])\//, (_, drive: string) => `${drive.toUpperCase()}:/`);
}

function lastCd(text: string): string | null {
  const moves = [
    ...text.matchAll(/(?:^|[;&|(\n])\s*(?:cd|Set-Location|pushd)\s+("[^"]+"|'[^']+'|[^\s;&|)]+)/g),
  ];
  const target = moves[moves.length - 1]?.[1];
  return target ? unquote(target) : null;
}

async function dirOf($: $, command: string, upTo: number): Promise<string> {
  return lastCd(command.slice(0, upTo)) ?? (await $.session.cwd());
}

// A pass counts on the pushed commit's tree, or on the working tree it was committed from. While
// other sessions keep uncommitted edits, a commit of only this session's files never matches the
// tree the checks ran on; the working tree, unchanged since the checks, stands in for it.
async function passesOf($: $, top: string, checks: string[]) {
  const head = await git($, top, ["rev-parse", "HEAD^{tree}"]);
  const now = await workTree($, top);
  const passed = await passedOf($, top);
  const missing = checks.filter(
    (check) => head === null || (passed[check] !== head && passed[check] !== now),
  );
  if (head !== null && missing.length > 0 && (await rebasedPass($, top, passed, missing))) {
    return { missing: [], onWorkTree: false, rebased: true };
  }
  const onWorkTree = missing.length === 0 && checks.some((check) => passed[check] !== head);
  return { missing, onWorkTree, rebased: false };
}

async function missingFor($: $, top: string, checks: string[]): Promise<string[]> {
  return (await passesOf($, top, checks)).missing;
}

async function guard<R extends ToolCallResult<string>>(
  $: $,
  command: string,
  pipes: boolean,
  run: (command: string) => Promise<R>,
): Promise<R | Denied> {
  const push = PUSH.exec(command);

  if (push) {
    const dir = push[1] ? unquote(push[1]) : await dirOf($, command, push.index);
    const top = await git($, dir, ["rev-parse", "--show-toplevel"]);
    const plan = top ? await planOf($, top) : null;
    if (top && plan) {
      const { missing, onWorkTree, rebased } = await passesOf($, top, plan.checks);
      if (plan.skipped.length > 0) {
        $.ui.toast(`push-guard：這個分支預期 ${plan.skipped.join("、")} 會失敗，不要求通過。`);
      }
      if (rebased) {
        $.ui.toast(
          "push-guard：upstream 有新 commit，但沒有動到這次修改的檔案，沿用 pull 前的檢查結果（合併後的組合交給 CI）。",
        );
      }
      if (onWorkTree) {
        $.ui.toast(
          "push-guard：檢查是在含有其他未 commit 修改的工作區上通過的，這次 push 的 commit 沒有包含那些修改。",
        );
      }
      if (missing.length > 0 && (await onlySkippable($, top, false))) {
        $.ui.toast("push-guard：這次 push 只改了 skipWhenOnly 列出的路徑，不用跑檢查，直接放行。");
      } else if (missing.length > 0) {
        return {
          deny: [
            `push-guard：${CONFIG} 規定這些檢查要在這次 push 的內容上通過：`,
            ...missing.map((check) => `  - ${check}`),
            `呼叫 ${TOOL} 工具（${TOOL_ID}），它會依序跑完並記錄結果，再重新 push；或把每項檢查單獨執行（可以用 && 串接；Bash 可以接 pipe，PowerShell 不行；不能用 || 或 ;）。`,
            "被中斷或移到背景的執行不算數。",
          ].join("\n"),
        };
      }
    }
    return run(command);
  }

  const top = await git($, await dirOf($, command, command.length), [
    "rev-parse",
    "--show-toplevel",
  ]);
  const plan = top ? await planOf($, top) : null;
  const done = top && plan ? ranChecks(command, plan.checks, pipes) : [];
  // Without pipefail a piped check exits with the last stage's status, not its own.
  const piped = done.length > 0 && command.includes("|");
  const ran = await run(piped ? `set -o pipefail; ${command}` : command);
  if (!top || done.length === 0) return ran;
  if (ran.deny !== undefined || ran.isError === true) return ran;
  const result = ran.result as { interrupted?: boolean; backgroundTaskId?: string } | undefined;
  if (result?.interrupted || result?.backgroundTaskId) {
    const why = result.backgroundTaskId ? "移到背景" : "中斷";
    $.ui.toast(
      `push-guard：${done.join("、")} 被${why}，這次不算通過。用 /push-checks run，或在前景重跑。`,
    );
    return ran;
  }

  const tree = await workTree($, top);
  if (tree) await recordPass($, top, tree, done);
  return ran;
}

async function shellArgv($: $, command: string): Promise<string[]> {
  return (await $.env.get("OS")) === "Windows_NT"
    ? ["cmd", "/d", "/s", "/c", command]
    : ["sh", "-c", command];
}

function tail(text: string): string {
  return text.trimEnd().split("\n").slice(-TAIL_LINES).join("\n");
}

type CheckResult = { check: string; ok: boolean; seconds: number; exitCode: number };
type LastRun = { finishedAt: number; results: CheckResult[]; tail?: string };

const lastRunKey = (top: string) => `lastRun:${top}`;
let running: string | null = null;

async function runChecks($: $, top: string, checks: string[]): Promise<LastRun> {
  const results: CheckResult[] = [];
  let failureTail: string | undefined;
  for (const [index, check] of checks.entries()) {
    $.ui.status(`push-checks ${index + 1}/${checks.length} · ${check}`);
    const start = await $.clock.now();
    const ran = await $.process.run(await shellArgv($, check), {
      cwd: top,
      timeoutMs: RUN_TIMEOUT_MS,
    });
    const ok = ran.exitCode === 0;
    const seconds = Math.round(((await $.clock.now()) - start) / 1000);
    results.push({ check, ok, seconds, exitCode: ran.exitCode });
    if (!ok) {
      failureTail = tail(`${ran.stdout}\n${ran.stderr}`);
      break;
    }
  }
  const passedChecks = results.filter((result) => result.ok).map((result) => result.check);
  const tree = passedChecks.length > 0 ? await workTree($, top) : null;
  if (tree) await recordPass($, top, tree, passedChecks);
  const lastRun: LastRun = { finishedAt: await $.clock.now(), results };
  if (failureTail) lastRun.tail = failureTail;
  await $.store.set(lastRunKey(top), lastRun);
  return lastRun;
}

async function runInBackground($: $, top: string, checks: string[]): Promise<void> {
  running = top;
  try {
    const lastRun = await runChecks($, top, checks);
    const failure = lastRun.results.find((result) => !result.ok);
    $.ui.toast(
      failure
        ? `✗ push-checks：${failure.check} 失敗（exit ${failure.exitCode}），用 /push-checks 看輸出`
        : `✓ push-checks：${lastRun.results.length} 項全部通過`,
    );
  } catch (error) {
    $.ui.toast(`✗ push-checks 執行中斷：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    $.ui.status(undefined);
    running = null;
  }
}

// The model's way to run the checks: the guard runs them itself and waits, so they count
// whatever shell the model would have reached for. Waiting on the processes costs no hook budget.
async function runForModel($: $, cwd: string | undefined): Promise<string> {
  const top = await git($, cwd ?? (await $.session.cwd()), ["rev-parse", "--show-toplevel"]);
  const plan = top ? await planOf($, top) : null;
  if (!top || !plan) return `這個專案沒有 ${CONFIG}，push 不受保護，不需要跑檢查。`;
  if (running) return "push-checks 已經在執行中，等它跑完再呼叫一次查看結果。";
  if (await onlySkippable($, top, true))
    return "跟 upstream 比，這次只改了 skipWhenOnly 列出的路徑，不需要跑檢查，可以直接 commit 和 push。";
  if ((await missingFor($, top, plan.checks)).length === 0)
    return `檢查在目前的內容上已經通過，不需要重跑，可以直接 commit 和 push。\n\n${await statusText($, top, plan)}`;
  running = top;
  try {
    const lastRun = await runChecks($, top, plan.checks);
    const failure = lastRun.results.find((result) => !result.ok);
    const verdict = failure
      ? `✗ ${failure.check} 失敗（exit ${failure.exitCode}），修好後再呼叫一次。`
      : `✓ ${lastRun.results.length} 項全部通過，可以 push。`;
    return `${verdict}\n\n${await statusText($, top, plan)}`;
  } finally {
    $.ui.status(undefined);
    running = null;
  }
}

function ago(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "剛剛";
  return minutes < 60 ? `${minutes} 分鐘前` : `${Math.round(minutes / 60)} 小時前`;
}

async function statusText($: $, top: string, plan: Plan): Promise<string> {
  const missing = await missingFor($, top, plan.checks);
  const lines = plan.checks.map((check) => `${missing.includes(check) ? "✗" : "✓"} ${check}`);
  for (const check of plan.skipped) lines.push(`– ${check}（這個分支預期失敗，略過）`);
  if (running === top) lines.push("", "執行中，進度看狀態列");
  const lastRun = (await $.store.get(lastRunKey(top))) as LastRun | undefined;
  if (lastRun) {
    lines.push("", `上次執行：${ago((await $.clock.now()) - lastRun.finishedAt)}`);
    for (const result of lastRun.results) {
      const exit = result.ok ? "" : `（exit ${result.exitCode}）`;
      lines.push(`  ${result.ok ? "✓" : "✗"} ${result.check}  ${result.seconds}s${exit}`);
    }
    if (lastRun.tail) lines.push("", lastRun.tail);
  }
  return lines.join("\n");
}

const failed: Denied = { deny: "push-guard：檢查程式本身出錯，這次 push 沒有放行。" };

export const register: Register = (on) => {
  on("tool.call", { tool: "Bash" }, ($, e, next) =>
    guard($, e.command, true, (command) => next({ ...e, command })),
  ).catch(($, e, next) => (next.called ? next(e) : failed));

  on("tool.call", { tool: "PowerShell" }, ($, e, next) =>
    guard($, e.command, false, (command) => next({ ...e, command })),
  ).catch(($, e, next) => (next.called ? next(e) : failed));

  on("session.start", async ($, e, next) => {
    await $.command.register({
      name: "push-checks",
      description: "顯示 push 前檢查的狀態；加上 run 會在背景執行檢查",
      argumentHint: "[run]",
    });
    await $.tool.register({
      name: TOOL,
      description: [
        `在有 ${CONFIG} 的專案 git push 之前呼叫：依序執行檔案裡列出的每項檢查，等全部跑完（可能要好幾分鐘）並記錄哪些通過，push-guard 就會放行這次 push。`,
        "用這個工具，不要自己用 Bash 或 PowerShell 跑那些檢查。結果附上每項耗時，失敗時附上最後幾行輸出。",
      ].join(""),
      inputSchema: {
        type: "object",
        properties: {
          cwd: {
            type: "string",
            description: "要檢查的 repo 目錄（例如 worktree），預設是 session 的目錄",
          },
        },
      },
      isDeferred: false,
    });
    return next(e);
  });

  on("tool.call", { tool: TOOL_ID }, async ($, e) => {
    const cwd = "cwd" in e && typeof e.cwd === "string" ? e.cwd : undefined;
    return { result: await runForModel($, cwd) };
  }).catch(() => ({ deny: "push-checks 工具本身出錯，檢查沒有跑完，這次不算通過。" }));

  on("command.run", { command: "push-checks" }, async ($, e) => {
    const cwd = await $.session.cwd();
    const top = await git($, cwd, ["rev-parse", "--show-toplevel"]);
    const plan = top ? await planOf($, top) : null;
    if (!top || !plan) return { text: `這個專案沒有 ${CONFIG}，push 不受保護。` };
    if (e.args.trim() === "run") {
      if (running) return { text: "push-checks 已經在執行中，進度看狀態列。" };
      void runInBackground($, top, plan.checks);
      return {
        text: `已在背景開始執行 ${plan.checks.length} 項檢查，進度看狀態列，完成時會跳通知。`,
      };
    }
    return { text: await statusText($, top, plan) };
  });
};
