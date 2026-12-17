#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const STRIP_DIRS = new Set([
  ".claude",
  ".agents",
  ".codex",
  ".gemini",
  ".junie",
  ".kiro",
  ".continue",
  ".roo",
  ".trae",
  ".cursor",
  ".windsurf",
  ".clinerules",
  ".remember",
  ".gitnexus",
  "graphify-out",
  "openspec",
  "docs",
  "doc",
  "adr",
  "audit-reports",
]);
const STRIP_FILES = new Set([
  "claude.md",
  "claude.local.md",
  "agents.md",
  "gemini.md",
  "context.md",
  "impossible.md",
  ".cursorrules",
  ".windsurfrules",
  ".clinerules",
  "copilot-instructions.md",
  "skills-lock.json",
]);
const STRIP_EXT = new Set([".md", ".mdx"]);
const SOURCE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte"]);
const SKIP_WALK = new Set(["node_modules", ".git"]);

function parseArgs(argv) {
  const out = { repo: process.cwd(), target: null, base: null, exclude: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--repo") out.repo = argv[++i];
    else if (a === "--target") out.target = argv[++i];
    else if (a === "--base") out.base = argv[++i];
    else if (a === "--exclude") out.exclude.push(argv[++i]);
    else if (!out.scope) out.scope = a;
    else throw new Error(`unexpected argument: ${a}`);
  }
  return out;
}

function git(repo, args, opts = {}) {
  const r = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    ...opts,
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${(r.stderr || "").trim()}`);
  return r.stdout;
}

function tryGit(repo, args) {
  try {
    return git(repo, args).trim();
  } catch {
    return null;
  }
}

function readConfig(repo) {
  const p = path.join(repo, ".claude", "audit.json");
  if (!fs.existsSync(p)) return {};
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function defaultTarget(repo) {
  const ref = tryGit(repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  return ref ? ref.replace(/^origin\//, "") : "main";
}

function resolveScope(repo, scope, target, base) {
  if (!scope)
    return {
      mode: "project",
      head: git(repo, ["rev-parse", "HEAD"]).trim(),
      base: null,
      label: "project",
    };
  let m = scope.match(/^!(\d+)$/);
  if (m) {
    git(repo, ["fetch", "-q", "origin", `merge-requests/${m[1]}/head`]);
    return diffScope(
      repo,
      "mr",
      `mr-${m[1]}`,
      git(repo, ["rev-parse", "FETCH_HEAD"]).trim(),
      target,
      base,
    );
  }
  m = scope.match(/^#(\d+)$/);
  if (m) {
    git(repo, ["fetch", "-q", "origin", `pull/${m[1]}/head`]);
    return diffScope(
      repo,
      "pr",
      `pr-${m[1]}`,
      git(repo, ["rev-parse", "FETCH_HEAD"]).trim(),
      target,
      base,
    );
  }
  m = scope.match(/^(.+?)\.\.\.?(.+)$/);
  if (m) {
    const head = git(repo, ["rev-parse", m[2]]).trim();
    const from = git(repo, ["rev-parse", m[1]]).trim();
    return { mode: "range", head, base: from, label: `range-${head.slice(0, 8)}` };
  }
  tryGit(repo, ["fetch", "-q", "origin", scope]);
  const head =
    tryGit(repo, ["rev-parse", `origin/${scope}`]) || git(repo, ["rev-parse", scope]).trim();
  return diffScope(repo, "branch", `branch-${scope.replace(/[^\w.-]+/g, "-")}`, head, target, base);
}

function diffScope(repo, mode, label, head, target, base) {
  if (base) return { mode, head, base: git(repo, ["rev-parse", base]).trim(), label };
  tryGit(repo, ["fetch", "-q", "origin", target]);
  const targetRef = tryGit(repo, ["rev-parse", `origin/${target}`]) ? `origin/${target}` : target;
  return { mode, head, base: git(repo, ["merge-base", targetRef, head]).trim(), label, target };
}

const under = (norm, prefix) => {
  const p = prefix.replace(/\/+$/, "");
  return norm === p || norm.startsWith(p + "/") || p.startsWith(norm + "/");
};

function isStripped(relPath, exclude, keep = []) {
  const norm = relPath.split(path.sep).join("/");
  if (keep.some((k) => under(norm, k))) return false;
  if (
    exclude.some(
      (e) => norm === e.replace(/\/+$/, "") || norm.startsWith(e.replace(/\/+$/, "") + "/"),
    )
  )
    return true;
  const parts = norm.split("/");
  const name = parts[parts.length - 1].toLowerCase();
  if (parts.slice(0, -1).some((p) => STRIP_DIRS.has(p.toLowerCase()))) return true;
  if (STRIP_DIRS.has(name)) return true;
  if (STRIP_FILES.has(name)) return true;
  if (norm.toLowerCase().startsWith(".github/instructions/")) return true;
  return STRIP_EXT.has(path.extname(name));
}

function walk(dir, root, visit) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_WALK.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    const rel = path.relative(root, abs);
    if (visit(rel, abs, entry) === false) continue;
    if (entry.isDirectory()) walk(abs, root, visit);
  }
}

function strip(ws, exclude, keep) {
  const removed = [];
  walk(ws, ws, (rel, abs, entry) => {
    if (!isStripped(rel, exclude, keep)) return true;
    fs.rmSync(abs, { recursive: true, force: true });
    removed.push(rel.split(path.sep).join("/") + (entry.isDirectory() ? "/" : ""));
    return false;
  });
  return removed;
}

function exportTree(repo, head, ws, runDir) {
  const index = path.join(runDir, "export.index");
  const env = { ...process.env, GIT_INDEX_FILE: index };
  git(repo, ["read-tree", head], { env });
  git(repo, ["checkout-index", "-a", "-f", `--prefix=${ws.split(path.sep).join("/")}/`], { env });
  fs.rmSync(index, { force: true });
}

function packageJsons(ws) {
  const found = [];
  walk(ws, ws, (rel, abs, entry) => {
    if (entry.isDirectory()) return rel.split(path.sep).length < 3;
    if (entry.name === "package.json") found.push(abs);
    return true;
  });
  return found;
}

function detectStack(ws) {
  const deps = {};
  const packages = [];
  for (const file of packageJsons(ws)) {
    let pkg;
    try {
      pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    Object.assign(deps, pkg.dependencies || {}, pkg.devDependencies || {});
    packages.push(path.relative(ws, path.dirname(file)).split(path.sep).join("/") || ".");
  }
  const has = (n) => Object.prototype.hasOwnProperty.call(deps, n);
  const frameworks = [];
  if (has("react") || has("next")) frameworks.push("react");
  if (has("vue") || has("nuxt")) frameworks.push("vue");
  const LOCKS = [
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lockb", "bun"],
    ["bun.lock", "bun"],
    ["package-lock.json", "npm"],
  ];
  let root = packages.includes(".") ? "." : packages[0] || ".";
  let pm = "npm";
  for (const dir of [".", ...packages.filter((p) => p !== ".")]) {
    const lock = LOCKS.find(([f]) => fs.existsSync(path.join(ws, dir, f)));
    if (lock) {
      root = dir;
      pm = lock[1];
      break;
    }
  }
  const testRunner = has("vitest") ? "vitest" : has("jest") ? "jest" : null;
  const exec = { pnpm: "pnpm exec", npm: "npx", yarn: "yarn", bun: "bunx" }[pm];
  const install = {
    pnpm: "pnpm install --frozen-lockfile --ignore-scripts",
    npm: "npm ci --ignore-scripts",
    yarn: "yarn install --frozen-lockfile --ignore-scripts",
    bun: "bun install --frozen-lockfile --ignore-scripts",
  }[pm];
  const audit = {
    pnpm: "pnpm audit --json",
    npm: "npm audit --json",
    yarn: "yarn audit --json",
    bun: null,
  }[pm];
  const checkerCommands = [];
  if (testRunner === "vitest") checkerCommands.push(`${exec} vitest run`);
  if (testRunner === "jest") checkerCommands.push(`${exec} jest`);
  if (has("vue-tsc")) checkerCommands.push(`${exec} vue-tsc`);
  else if (has("typescript")) checkerCommands.push(`${exec} tsc`);
  const i18n = ["i18next", "react-i18next", "vue-i18n", "next-intl", "@nuxtjs/i18n"].filter(has);
  const router = [
    "react-router",
    "react-router-dom",
    "@tanstack/react-router",
    "vue-router",
    "next",
    "nuxt",
  ].filter(has);
  return {
    packages,
    root,
    frameworks,
    pm,
    testRunner,
    installCommand: install,
    auditCommand: audit,
    checkerCommands,
    i18n,
    router,
    typescript: has("typescript"),
  };
}

function sourceInventory(ws) {
  const groups = {};
  let total = 0;
  walk(ws, ws, (rel, _abs, entry) => {
    if (entry.isDirectory()) return true;
    if (!SOURCE_EXT.has(path.extname(rel))) return true;
    total++;
    const parts = rel.split(path.sep);
    const key =
      parts[0] === "src" && parts.length > 2
        ? `src/${parts[1]}`
        : parts.length > 1
          ? parts[0]
          : ".";
    groups[key] = (groups[key] || 0) + 1;
    return true;
  });
  return { total, groups };
}

function writeChanges(repo, scope, ws, exclude, keep) {
  const nameStatus = git(repo, [
    "diff",
    "--no-renames",
    "--name-status",
    scope.base,
    scope.head,
  ]).trim();
  const rows = nameStatus ? nameStatus.split("\n").map((l) => l.split("\t")) : [];
  const kept = rows.filter(([, p]) => !isStripped(p, exclude, keep));
  const dir = path.join(ws, ".audit-input");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "CHANGED_FILES.txt"),
    kept.map(([s, p]) => `${s}\t${p}`).join("\n") + "\n",
  );
  const chunks = [];
  for (let i = 0; i < kept.length; i += 100) {
    const paths = kept.slice(i, i + 100).map(([, p]) => p);
    chunks.push(
      git(repo, ["diff", "--no-color", "--no-renames", scope.base, scope.head, "--", ...paths]),
    );
  }
  fs.writeFileSync(path.join(dir, "CHANGES.patch"), chunks.join(""));
  return { changed: kept.length, hiddenFromReviewers: rows.length - kept.length };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const repo = git(args.repo, ["rev-parse", "--show-toplevel"]).trim();
  const config = readConfig(repo);
  const exclude = [...(config.exclude || []), ...args.exclude];
  const keep = config.keep || [];
  const target = args.target || config.targetBranch || defaultTarget(repo);
  const scope = resolveScope(repo, args.scope, target, args.base);

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const runId = `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
  const runDir = path.join(os.tmpdir(), "claylee-audit", runId);
  const ws = path.join(runDir, "ws");
  fs.mkdirSync(ws, { recursive: true });

  exportTree(repo, scope.head, ws, runDir);
  const removed = strip(ws, exclude, keep);
  const changes = scope.base ? writeChanges(repo, scope, ws, exclude, keep) : null;
  const stack = detectStack(ws);
  if (config.checkerCommands) stack.checkerCommands = config.checkerCommands;
  const inventory = sourceInventory(ws);

  const warnings = [];
  if (scope.mode === "project" && tryGit(repo, ["status", "--porcelain", "--untracked-files=no"]))
    warnings.push("The working tree has uncommitted changes; only the committed HEAD is audited.");
  const repoName = path.basename(repo).toLowerCase();
  if (runDir.toLowerCase().includes(repoName))
    warnings.push(`The run directory path contains the project name "${repoName}".`);

  const meta = {
    runId,
    runDir,
    ws,
    repo,
    scope: { ...scope, target: scope.target || null },
    stack,
    inventory,
    changes,
    removed,
    config: {
      baseUrl: config.baseUrl || null,
      maxParallel: config.maxParallel || 3,
      model: config.model || null,
    },
    warnings,
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(runDir, "meta.json"), JSON.stringify(meta, null, 2));
  console.log(
    JSON.stringify({ ...meta, removed: `${removed.length} paths (see meta.json)` }, null, 2),
  );
}

try {
  main();
} catch (e) {
  console.error(`export-clean: ${e.message}`);
  process.exit(1);
}
