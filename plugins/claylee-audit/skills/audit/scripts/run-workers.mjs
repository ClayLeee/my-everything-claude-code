#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const refs = path.resolve(here, "..", "references");

const TOOLS = {
  review: ["Read", "Grep", "Glob"],
  check: ["Read", "Grep", "Glob", "Write", "Edit", "Bash"],
  flow: [],
};
const KIND_MODEL = { review: "opus", check: "sonnet", flow: "sonnet" };
const SUSPICIOUS = [
  /homedir\s*\(/,
  /process\.env\.(HOME|USERPROFILE|APPDATA)/,
  /[A-Za-z]:[\\/]+Users[\\/]/,
  /\/(home|Users)\/[^/\s"'`]+/,
  /\.claude[\\/]/,
];
const RELATIVE = /["'`](\.\.?(?:[\\/][^"'`\s]*)?)["'`]/g;

function escapingPath(ws, file, text) {
  for (const m of text.matchAll(RELATIVE)) {
    const rel = path.relative(ws, path.resolve(path.dirname(file), m[1]));
    if (rel.startsWith("..") || path.isAbsolute(rel)) return m[1];
  }
  return null;
}

function parseArgs(argv) {
  const out = { parallel: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--run-dir") out.run = argv[++i];
    else if (argv[i] === "--jobs") out.jobs = argv[++i];
    else if (argv[i] === "--parallel") out.parallel = Number(argv[++i]);
    else throw new Error(`unexpected argument: ${argv[i]}`);
  }
  if (!out.run || !out.jobs)
    throw new Error("usage: run-workers.mjs --run-dir <runDir> --jobs <jobs.json> [--parallel N]");
  return out;
}

const readRef = (rel) => fs.readFileSync(path.join(refs, rel), "utf8").trim();

function scopeBlock(meta, job) {
  const lines = ["## Scope of this run", ""];
  if (meta.scope.mode === "project")
    lines.push("Mode: whole project. Review the code base as it stands.");
  else
    lines.push(
      `Mode: change review (${meta.scope.mode}). The change under review is in \`.audit-input/CHANGES.patch\`, and the files it touches are listed in \`.audit-input/CHANGED_FILES.txt\`. The rest of the working directory is the code base after the change, for context.`,
    );
  if (job.focus && job.focus.length)
    lines.push(
      "",
      `Focus on these paths: ${job.focus.map((f) => `\`${f}\``).join(", ")}. Read outside them only to follow a call or a type.`,
    );
  if (fs.existsSync(path.join(meta.ws, ".audit-input", "dependency-audit.json")))
    lines.push(
      "",
      "The package manager's vulnerability report is in `.audit-input/dependency-audit.json`.",
    );
  lines.push(
    "",
    `Detected stack: frameworks ${meta.stack.frameworks.join(", ") || "none"}; package manager ${meta.stack.pm}; test runner ${meta.stack.testRunner || "none"}; router ${meta.stack.router.join(", ") || "none"}; i18n ${meta.stack.i18n.join(", ") || "none"}; TypeScript ${meta.stack.typescript ? "yes" : "no"}.`,
  );
  if (job.notes) lines.push("", job.notes);
  return lines.join("\n");
}

function buildPrompt(meta, job) {
  if (job.kind === "review") {
    const parts = [readRef("worker-preamble.md"), readRef(`lanes/${job.lane}.md`)];
    for (const fw of meta.stack.frameworks) parts.push(readRef(`frameworks/${fw}.md`));
    parts.push(scopeBlock(meta, job));
    return parts.join("\n\n---\n\n");
  }
  if (job.kind === "flow") {
    const info = [
      "## This session",
      "",
      `Base URL: ${job.baseUrl || meta.config.baseUrl}`,
      `Signed in as: ${job.role || "nobody (anonymous visitor)"}`,
      `Persona to play: ${job.persona || "a first-time visitor"}`,
      `Tag for records you create: AUDIT-${meta.runId.slice(0, 8)}`,
      job.routes && job.routes.length
        ? `Pages to cover:\n${job.routes.map((r) => `- ${r}`).join("\n")}`
        : "Pages to cover: discover them from the navigation.",
      job.notes ? `\n${job.notes}` : "",
    ];
    return [readRef("lanes/g-user-flows.md"), info.join("\n")].join("\n\n---\n\n");
  }
  if (job.kind === "check") {
    const findings = fs.readFileSync(path.resolve(meta.runDir, job.findingsFile), "utf8");
    const cmds =
      meta.stack.checkerCommands.map((c) => `- \`${c} …\``).join("\n") ||
      "- (none: verify by reading code only)";
    return [
      readRef("checker.md"),
      `## Your job id\n\n\`${job.id}\` — put any file you write under a folder named \`__audit__/${job.id}/\` inside the source tree.`,
      `## Commands you may run\n\n${cmds}`,
      scopeBlock(meta, { ...job, notes: null }),
      `## Findings to verify\n\n\`\`\`json\n${findings.trim()}\n\`\`\``,
    ].join("\n\n---\n\n");
  }
  throw new Error(`job ${job.id}: unknown kind ${job.kind}`);
}

function mcpConfig(meta, job) {
  const args = [
    "-y",
    "@playwright/mcp@latest",
    "--isolated",
    "--output-dir",
    path.join(meta.runDir, "artifacts", job.id),
  ];
  if (job.storageState) args.push("--storage-state", path.resolve(meta.runDir, job.storageState));
  const server =
    process.platform === "win32"
      ? { type: "stdio", command: "cmd", args: ["/c", "npx", ...args] }
      : { type: "stdio", command: "npx", args };
  const file = path.join(meta.runDir, "mcp", `${job.id}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { playwright: server } }, null, 2));
  return file;
}

function cliArgs(meta, job) {
  const args = [
    "-p",
    "--restricted",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--permission-mode",
    "dontAsk",
  ];
  const model = job.model || meta.config.model || KIND_MODEL[job.kind];
  if (model) args.push("--model", model);
  args.push("--tools", TOOLS[job.kind].join(","));
  const allowed = [...TOOLS[job.kind].filter((t) => t !== "Bash")];
  if (job.kind === "flow") {
    args.push("--strict-mcp-config", "--mcp-config", mcpConfig(meta, job));
    allowed.push("mcp__playwright");
  } else {
    args.push("--strict-mcp-config");
  }
  if (job.kind === "check")
    for (const c of meta.stack.checkerCommands) allowed.push(`Bash(${c}:*)`);
  if (allowed.length) args.push("--allowedTools", ...allowed);
  return args;
}

function cwdFor(meta, job) {
  if (job.kind === "check") return path.join(meta.ws, meta.stack.root || ".");
  if (job.kind !== "flow") return meta.ws;
  const dir = path.join(meta.runDir, "flow-cwd", job.id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function runOne(meta, job) {
  const prompt = buildPrompt(meta, job);
  const args = cliArgs(meta, job);
  const cwd = cwdFor(meta, job);
  const logDir = path.join(meta.runDir, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, `${job.id}.prompt.md`), prompt);
  const rawPath = path.join(logDir, `${job.id}.jsonl`);
  const raw = fs.createWriteStream(rawPath);
  const started = Date.now();
  const timeoutMs = (job.timeoutMinutes || (job.kind === "flow" ? 45 : 30)) * 60000;
  setJob(meta, job.id, { state: "running", startedAt: started });

  return new Promise((resolve) => {
    const child = spawn("claude", args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    children.add(child);
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    child.stdout.pipe(raw);
    child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-4000)));
    child.on("error", (e) => (stderr += `\nspawn error: ${e.message}`));
    child.stdin.end(prompt);
    child.on("close", (code) => {
      clearTimeout(timer);
      children.delete(child);
      if (stopping) return;
      const done = () =>
        resolve(
          finish(meta, job, { code, stderr, timedOut, rawPath, cwd, ms: Date.now() - started }),
        );
      if (raw.writableFinished) done();
      else {
        raw.once("finish", done);
        raw.end();
      }
    });
  });
}

function readEvents(rawPath) {
  return fs
    .readFileSync(rawPath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function samePath(a, b) {
  const n = (p) =>
    path
      .resolve(p)
      .toLowerCase()
      .replace(/[\\/]+$/, "");
  return a && b && n(a) === n(b);
}

function checkIsolation(meta, job, events, cwd) {
  const problems = [];
  const init = events.find((e) => e.type === "system" && e.subtype === "init");
  if (!init) return ["no init event: the worker did not start"];
  if (!samePath(init.cwd, cwd)) problems.push(`cwd was ${init.cwd}`);
  const hooks = events.filter((e) => e.type === "system" && /^hook/i.test(e.subtype || ""));
  if (hooks.length) problems.push(`${hooks.length} hook events ran`);
  const pluginSkills = (init.skills || []).filter((s) => String(s).includes(":"));
  if (pluginSkills.length) problems.push(`plugin skills loaded: ${pluginSkills.join(", ")}`);
  if (init.memory_paths && Object.values(init.memory_paths).some(Boolean))
    problems.push("auto-memory was enabled");
  const servers = (init.mcp_servers || []).map((s) => s.name);
  const wantServers = job.kind === "flow" ? ["playwright"] : [];
  if (servers.sort().join(",") !== wantServers.join(","))
    problems.push(`MCP servers: ${servers.join(", ") || "none"}`);
  const extra = (init.tools || []).filter(
    (t) => !TOOLS[job.kind].includes(t) && !t.startsWith("mcp__playwright__"),
  );
  if (extra.length) problems.push(`unexpected tools: ${extra.join(", ")}`);
  if (job.kind === "check") problems.push(...scanAuditFiles(meta.ws, job.id));
  return problems;
}

function scanAuditFiles(ws, id) {
  const hits = [];
  const visit = (dir, inAudit, parent) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) visit(abs, inAudit || (parent === "__audit__" && e.name === id), e.name);
      else if (inAudit) {
        const text = fs.readFileSync(abs, "utf8");
        const re = SUSPICIOUS.find((r) => r.test(text));
        const escape = escapingPath(ws, abs, text);
        if (re || escape) {
          hits.push(`${path.relative(ws, abs)} reaches outside the workspace (${re ?? escape})`);
        }
      }
    }
  };
  visit(ws, false, null);
  return hits;
}

function extractJson(text) {
  if (!text) return null;
  const fenced = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const c of [...fenced.reverse(), text]) {
    try {
      return JSON.parse(c.trim());
    } catch {}
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(c.slice(start, end + 1));
      } catch {}
    }
  }
  return null;
}

function finish(meta, job, run) {
  const events = fs.existsSync(run.rawPath) ? readEvents(run.rawPath) : [];
  const result = events.find((e) => e.type === "result") || {};
  const problems = checkIsolation(meta, job, events, run.cwd);
  const output = extractJson(result.result);
  let status = "ok";
  if (run.timedOut) status = "timeout";
  else if (problems.length) status = "isolation-breach";
  else if (run.code !== 0 || result.is_error) status = "error";
  else if (!output) status = "unparsed";
  const record = {
    job,
    status,
    isolation: { ok: problems.length === 0, problems },
    costUsd: result.total_cost_usd ?? null,
    durationMs: run.ms,
    stderrTail: run.stderr.slice(-800),
    output: status === "isolation-breach" ? null : output,
    rawResult: output ? undefined : (result.result ?? null),
  };
  const dir = path.join(meta.runDir, "findings");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${job.id}.json`), JSON.stringify(record, null, 2));
  const count = output ? (output.findings || output.verdicts || []).length : 0;
  setJob(meta, job.id, {
    state: "done",
    status,
    items: count,
    costUsd: record.costUsd,
    durationMs: run.ms,
    problems,
  });
  console.log(
    `[${status}] ${job.id} — ${count} items, $${(record.costUsd ?? 0).toFixed(2)}, ${Math.round(run.ms / 1000)}s${problems.length ? ` — ${problems.join("; ")}` : ""}`,
  );
  return record;
}

let progress = null;
let stopping = false;
let runMeta = null;
const children = new Set();
const HEARTBEAT_MS = 10000;

function killTree(child) {
  if (child.exitCode !== null || !child.pid) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(-child.pid, "SIGTERM");
    }
  } catch {
    child.kill();
  }
}

function stop(meta, reason, exitCode) {
  if (stopping) return;
  stopping = true;
  for (const child of children) killTree(child);
  if (progress) {
    progress.state = "stopped";
    progress.stopReason = reason;
    for (const j of progress.jobs) {
      if (j.state === "running") {
        Object.assign(j, {
          state: "done",
          status: "stopped",
          durationMs: Date.now() - (j.startedAt ?? Date.now()),
        });
      } else if (j.state === "queued") {
        Object.assign(j, { state: "done", status: "skipped" });
      }
    }
    writeStatus(meta);
  }
  process.exit(exitCode);
}

function writeStatus(meta) {
  progress.updatedAt = Date.now();
  progress.totalCostUsd = progress.jobs.reduce((s, j) => s + (j.costUsd || 0), 0);
  const file = path.join(meta.runDir, "status.json");
  const body = JSON.stringify(progress, null, 2);
  try {
    fs.writeFileSync(`${file}.tmp`, body);
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    try {
      fs.writeFileSync(file, body);
    } catch {}
  }
}

function currentBaseUrl(meta) {
  if (meta.config.baseUrl || !meta.repo) return meta.config.baseUrl;
  try {
    const config = JSON.parse(
      fs.readFileSync(path.join(meta.repo, ".claude", "audit.json"), "utf8"),
    );
    return config.baseUrl || null;
  } catch {
    return null;
  }
}

function setJob(meta, id, patch) {
  Object.assign(
    progress.jobs.find((j) => j.id === id),
    patch,
  );
  writeStatus(meta);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const meta = JSON.parse(fs.readFileSync(path.join(args.run, "meta.json"), "utf8"));
  meta.config.baseUrl = currentBaseUrl(meta);
  const jobs = JSON.parse(fs.readFileSync(path.resolve(args.run, args.jobs), "utf8"));
  const ids = new Set();
  for (const j of jobs) {
    if (!j.id || ids.has(j.id)) throw new Error(`duplicate or missing job id: ${j.id}`);
    ids.add(j.id);
    if (!TOOLS[j.kind]) throw new Error(`job ${j.id}: kind must be review, check or flow`);
    if (j.kind === "flow" && !(j.baseUrl || meta.config.baseUrl))
      throw new Error(`job ${j.id}: no base URL`);
  }
  const parallel = args.parallel || meta.config.maxParallel || 3;
  runMeta = meta;
  progress = {
    runId: meta.runId,
    scope: meta.scope.label,
    batch: path.basename(args.jobs, ".json"),
    state: "running",
    pid: process.pid,
    startedAt: Date.now(),
    jobs: jobs.map((j) => ({ id: j.id, kind: j.kind, lane: j.lane || null, state: "queued" })),
  };
  writeStatus(meta);
  const heartbeat = setInterval(() => writeStatus(meta), HEARTBEAT_MS);
  for (const [signal, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
    ["SIGBREAK", 149],
  ]) {
    process.on(signal, () => stop(meta, signal, code));
  }
  const queue = [...jobs];
  const records = [];
  const lane = async () => {
    while (queue.length && !stopping) records.push(await runOne(meta, queue.shift()));
  };
  await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, lane));
  clearInterval(heartbeat);
  progress.state = "done";
  writeStatus(meta);
  const summary = {
    jobs: records.map((r) => ({
      id: r.job.id,
      kind: r.job.kind,
      status: r.status,
      costUsd: r.costUsd,
      isolation: r.isolation,
    })),
    totalCostUsd: records.reduce((s, r) => s + (r.costUsd || 0), 0),
  };
  fs.writeFileSync(
    path.join(args.run, `summary-${path.basename(args.jobs, ".json")}.json`),
    JSON.stringify(summary, null, 2),
  );
  console.log(
    `total $${summary.totalCostUsd.toFixed(2)}; ${records.filter((r) => r.status !== "ok").length} job(s) not ok`,
  );
}

main().catch((e) => {
  console.error(`run-workers: ${e.message}`);
  if (runMeta) stop(runMeta, `error: ${e.message}`, 1);
  process.exit(1);
});
