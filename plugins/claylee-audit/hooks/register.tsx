import { atom, read, update } from "claude-code";
import type { EngineInterface, Register } from "claude-code";

import type { JobView, RunView } from "../types";

const PANE = "claylee-audit";
const PANE_COLUMNS = 46;
const POLL_MS = 3000;
const HEARTBEAT_STALE_MS = 45_000;
const PRIMARY = "#89b4fa";
const GREEN = "#a6e3a1";
const YELLOW = "#f9e2af";
const RED = "#f38ba8";
const DIM = "#6c7086";
const SPIN = ["◐", "◓", "◑", "◒"];

const run = atom({ plugin: "claylee-audit", key: "run" } as const, null);

type $ = EngineInterface;

let root: string | null = null;
let timer: { cancel: () => void } | null = null;
let openedFor: string | null = null;
let lastText = "";
let muted = false;

const isAuditSkill = (skill: string) => /^(claylee-audit:)?audit$/.test(skill);

function openPane($: $) {
  return $.ui.open({ id: PANE, title: "Audit", columns: PANE_COLUMNS });
}

async function isOpen($: $): Promise<boolean> {
  return (await $.ui.panes()).some((p) => p.id === PANE);
}

async function runsRoot($: $): Promise<string> {
  if (root) return root;
  const tmp =
    (await $.env.get("TEMP")) ?? (await $.env.get("TMPDIR")) ?? (await $.env.get("TMP")) ?? "/tmp";
  root = `${tmp.replace(/[\\/]+$/, "")}/claylee-audit`;
  return root;
}

async function latest($: $): Promise<RunView | null> {
  const dir = await runsRoot($);
  if (!(await $.fs.exists(dir))) return null;
  const runs = (await $.fs.list(dir))
    .filter((e) => e.kind === "dir")
    .map((e) => e.name)
    .sort()
    .reverse();
  for (const name of runs.slice(0, 5)) {
    const file = `${dir}/${name}/status.json`;
    if (!(await $.fs.exists(file))) continue;
    const parsed = JSON.parse(await $.fs.read(file)) as Omit<RunView, "dir" | "seenAt">;
    const now = await $.clock.now();
    return settle({ ...parsed, dir: `${dir}/${name}`, seenAt: now }, now);
  }
  return null;
}

function settle(r: RunView, now: number): RunView {
  if (r.state !== "running" || now - r.updatedAt <= HEARTBEAT_STALE_MS) return r;
  return {
    ...r,
    state: "stopped",
    stopReason: "runner not responding",
    jobs: r.jobs.map((j) =>
      j.state === "running"
        ? {
            ...j,
            state: "done",
            status: "stopped",
            durationMs: r.updatedAt - (j.startedAt ?? r.updatedAt),
          }
        : j.state === "queued"
          ? { ...j, state: "done", status: "skipped" }
          : j,
    ),
  };
}

function isActive(r: RunView | null): boolean {
  return r?.state === "running";
}

function counts(r: RunView) {
  const of = (s: JobView["state"]) => r.jobs.filter((j) => j.state === s).length;
  return { running: of("running"), done: of("done"), queued: of("queued") };
}

async function poll($: $) {
  let next: RunView | null = null;
  try {
    next = await latest($);
  } catch {
    next = null;
  }
  const now = await $.clock.now();
  const text = JSON.stringify(next && { ...next, seenAt: 0 });
  const active = isActive(next);
  if (text !== lastText || active) {
    lastText = text;
    await update($, run, () => next);
  }
  if (next && active) {
    const c = counts(next);
    $.ui.status(`audit ${c.done}/${next.jobs.length}`);
    const key = `${next.runId}/${next.batch}`;
    if (openedFor !== key) {
      openedFor = key;
      if (!muted) void openPane($);
    }
  } else {
    $.ui.status(undefined);
  }
}

function glyph(j: JobView, frame: number): string {
  if (j.state === "queued") return "·";
  if (j.state === "running") return SPIN[frame % SPIN.length]!;
  if (j.status === "ok") return "✓";
  if (j.status === "isolation-breach") return "⚠";
  if (j.status === "stopped") return "■";
  if (j.status === "skipped") return "–";
  return "✗";
}

function color(j: JobView): string {
  if (j.state === "queued") return DIM;
  if (j.state === "running") return YELLOW;
  if (j.status === "skipped") return DIM;
  return j.status === "ok" ? GREEN : RED;
}

function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
}

function detail(j: JobView, now: number): string {
  if (j.state === "queued") return "queued";
  if (j.state === "running") return clock(now - (j.startedAt ?? now));
  if (j.status === "skipped") return "skipped";
  const label = j.status === "ok" ? `${j.items ?? 0} items` : (j.status ?? "done");
  return `${label} · ${clock(j.durationMs ?? 0)}`;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`;
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    await $.command.register({
      name: "audit-progress",
      description: "Toggle the claylee-audit progress pane (workers, isolation checks)",
      argumentHint: "[open|close]",
    });
    timer?.cancel();
    timer = $.clock.every(POLL_MS, () => void poll($));
    void poll($);
    return next(e);
  });

  on("skill.prompt", async ($, e, next) => {
    if (isAuditSkill(e.skill)) {
      muted = false;
      openedFor = null;
      try {
        await openPane($);
      } catch {}
    }
    return next(e);
  });

  on("ui.close", async ($, e, next) => {
    if (e.id === PANE && e.origin.kind === "person") muted = true;
    return next(e);
  });

  on("command.run", { command: "audit-progress" }, async ($, e) => {
    try {
      const want = e.args.trim().toLowerCase();
      const close = want === "close" || want === "off" || (want === "" && (await isOpen($)));
      if (close) {
        muted = true;
        await $.ui.close({ id: PANE });
        return { text: "Audit pane closed. /audit-progress opens it again." };
      }
      muted = false;
      await poll($);
      await openPane($);
      return { text: "Audit pane opened." };
    } catch (err) {
      return { text: `Audit pane could not toggle: ${String(err)}` };
    }
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e);
    const r = await read($, run);
    if (!r) {
      return (
        <Box flexDirection="column">
          <Text color={DIM} wrap="wrap">
            No audit run yet · /claylee-audit:audit
          </Text>
        </Box>
      );
    }
    const now = await $.clock.now();
    const frame = Math.floor(now / POLL_MS);
    const w = Math.max(28, e.props.bodyColumns ?? PANE_COLUMNS);
    const c = counts(r);
    const head = { running: "RUNNING", done: "DONE", stopped: "STOPPED" }[r.state];
    const headColor = { running: YELLOW, done: GREEN, stopped: RED }[r.state];

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text color={PRIMARY} bold>
            {clip(`AUDIT · ${r.scope}`, w - 10)}
          </Text>
          <Text color={headColor} bold>
            {head}
          </Text>
        </Box>
        <Text color={DIM} wrap="truncate-end">
          {`${r.batch} · ${c.running} running · ${c.done} done · ${c.queued} queued`}
        </Text>
        {r.state === "stopped" && r.stopReason && (
          <Text color={RED} wrap="truncate-end">
            {`stopped: ${r.stopReason}`}
          </Text>
        )}
        {r.jobs.map((j) => {
          const right = detail(j, now);
          return (
            <Box key={j.id} flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between">
                <Text
                  color={color(j)}
                >{`${glyph(j, frame)} ${clip(j.id, w - right.length - 5)}`}</Text>
                <Text color={DIM}>{right}</Text>
              </Box>
              {j.problems && j.problems.length > 0 && (
                <Text color={RED} wrap="wrap">
                  {`  ${j.problems.join("; ")}`}
                </Text>
              )}
            </Box>
          );
        })}
        <Text color={DIM} wrap="truncate-end">
          {r.dir}
        </Text>
      </Box>
    );
  });
};
