import { atom, read, update } from "claude-code";
import type { EngineInterface, Register } from "claude-code";

import type { JobView, RunView } from "../types";

const PANE = "claylee-audit";
const PANE_COLUMNS = 46;
const POLL_MS = 3000;
const STALE_MS = 6 * 60 * 60 * 1000;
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
    return { ...parsed, dir: `${dir}/${name}`, seenAt: await $.clock.now() };
  }
  return null;
}

function isActive(r: RunView | null, now: number): boolean {
  return Boolean(r && r.state === "running" && now - r.startedAt < STALE_MS);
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
  const active = isActive(next, now);
  if (text !== lastText || active) {
    lastText = text;
    await update($, run, () => next);
  }
  if (next && active) {
    const c = counts(next);
    $.ui.status(`audit ${c.done}/${next.jobs.length} · $${next.totalCostUsd.toFixed(2)}`);
    const key = `${next.runId}/${next.batch}`;
    if (openedFor !== key) {
      openedFor = key;
      void $.ui.open({ id: PANE, title: "Audit", columns: PANE_COLUMNS });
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
  return "✗";
}

function color(j: JobView): string {
  if (j.state === "queued") return DIM;
  if (j.state === "running") return YELLOW;
  return j.status === "ok" ? GREEN : RED;
}

function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
}

function detail(j: JobView, now: number): string {
  if (j.state === "queued") return "queued";
  if (j.state === "running") return clock(now - (j.startedAt ?? now));
  const cost = j.costUsd == null ? "" : ` · $${j.costUsd.toFixed(2)}`;
  const label = j.status === "ok" ? `${j.items ?? 0} items` : (j.status ?? "done");
  return `${label}${cost} · ${clock(j.durationMs ?? 0)}`;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`;
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    await $.command.register({
      name: "audit-progress",
      description: "Show the claylee-audit run in progress (workers, cost, isolation checks)",
    });
    timer?.cancel();
    timer = $.clock.every(POLL_MS, () => void poll($));
    void poll($);
    return next(e);
  });

  on("command.run", { command: "audit-progress" }, async ($) => {
    try {
      await poll($);
      await $.ui.open({ id: PANE, title: "Audit", columns: PANE_COLUMNS });
      return { text: "Audit pane opened." };
    } catch (err) {
      return { text: `Audit pane could not open: ${String(err)}` };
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
    const head = r.state === "running" ? "RUNNING" : "DONE";

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text color={PRIMARY} bold>
            {clip(`AUDIT · ${r.scope}`, w - 10)}
          </Text>
          <Text color={r.state === "running" ? YELLOW : GREEN} bold>
            {head}
          </Text>
        </Box>
        <Text color={DIM} wrap="truncate-end">
          {`${r.batch} · ${c.running} running · ${c.done} done · ${c.queued} queued · $${r.totalCostUsd.toFixed(2)}`}
        </Text>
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
