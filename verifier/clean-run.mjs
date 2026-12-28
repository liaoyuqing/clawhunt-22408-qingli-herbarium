#!/usr/bin/env node
// verifier/clean-run.mjs — 在干净目录里复跑安装、测试、类型检查与构建（AC2 证据）
// 用法: node verifier/clean-run.mjs --source <题包目录> --dest <干净目录> --python <解释器> [--logs <证据目录>] [--label 第N轮]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const ARGS = process.argv.slice(2);
function option(name, fallback) {
  const i = ARGS.indexOf(name);
  return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : fallback;
}
const SOURCE = path.resolve(option("--source", REPO));
const DEST = path.resolve(option("--dest", path.join(REPO, "..", "clean")));
const PY = option("--python", process.env.QL_PYTHON || "python");
const LOGS = path.resolve(option("--logs", path.join(REPO, "verification")));
const LABEL = option("--label", "clean-run");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const NODE = process.execPath;

function sanitize(text) {
  let out = String(text ?? "");
  for (const [needle, rep] of [[DEST, "<clean>"], [SOURCE, "<source>"], [REPO, "<repo>"]]) {
    out = out.split(needle).join(rep);
    out = out.split(needle.replaceAll("\\", "/")).join(rep);
  }
  out = out.replace(/https?:\/\/[^\s"'<>)]+/g, "<url>");
  out = out.replace(/[A-Za-z]:[\\/][^\s"'<>|]+/g, "<path>");
  out = out.replace(/\b[0-9a-f]{40,}\b/gi, "<sha>");
  return out;
}

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", ...(opts.env || {}) },
    encoding: "utf8",
    timeout: opts.timeout || 1200000,
    maxBuffer: 128 * 1024 * 1024,
    shell: process.platform === "win32" && /\.cmd$/i.test(cmd),
  });
  return { code: result.status === null ? 1 : result.status, out: (result.stdout || "") + (result.stderr || "") };
}

const EXCLUDE = /(node_modules|dist|__pycache__|\.pytest_cache|test-results|\.git|\.venv)([\\/]|$)/;
fs.rmSync(DEST, { recursive: true, force: true });
fs.mkdirSync(DEST, { recursive: true });
fs.cpSync(SOURCE, DEST, { recursive: true, filter: (p) => !EXCLUDE.test(p) });

const APP = path.join(DEST, "solution", "reference", "qingli_herbarium");
const VENV = path.join(DEST, ".venv");
const VENV_PY = process.platform === "win32" ? path.join(VENV, "Scripts", "python.exe") : path.join(VENV, "bin", "python");
const steps = [];
let failed = false;

function step(name, cmd, args, opts = {}) {
  const result = run(cmd, args, opts);
  steps.push({ name, code: result.code, out: sanitize(result.out) });
  process.stdout.write("[" + name + "] EXIT=" + result.code + "\n");
  if (result.code !== 0) {
    failed = true;
    process.stdout.write(sanitize(result.out).split("\n").slice(-25).join("\n") + "\n");
  }
  return result;
}

step("创建虚拟环境", PY, ["-m", "venv", VENV], { cwd: DEST });
step("安装后端依赖", VENV_PY, ["-m", "pip", "install", "--quiet", "-r", path.join(APP, "api", "requirements-dev.txt")], { cwd: DEST });
step("安装前端依赖", NPM, ["ci", "--no-audit", "--no-fund"], { cwd: path.join(APP, "web") });
step("安装验收器依赖", NPM, ["ci", "--no-audit", "--no-fund"], { cwd: path.join(REPO, "verifier") });
step("基线测试 pytest", VENV_PY, ["-m", "pytest", "-q", "-p", "no:cacheprovider", "tests"], { cwd: APP });
step("类型检查 tsc", NPM, ["run", "typecheck"], { cwd: path.join(APP, "web") });
step("前端单测 vitest", NPM, ["run", "test"], { cwd: path.join(APP, "web") });
step("前端构建 vite", NPM, ["run", "build"], { cwd: path.join(APP, "web") });
step("种子确定性", VENV_PY, ["-m", "app.seed", "--reset", "--hash"], { cwd: path.join(APP, "api"), env: { QL_DB_PATH: path.join(DEST, "seed-check.db") } });
step("验收器全量", NODE, [path.join(REPO, "verifier", "run.mjs"), "--app", APP, "--python", VENV_PY, "--only", "all", "--logs", path.join(DEST, "logs")], { cwd: REPO });

const summaryLines = [];
summaryLines.push("# " + LABEL + "：干净目录复跑");
summaryLines.push("");
summaryLines.push("- 运行时间（UTC）：" + new Date().toISOString());
summaryLines.push("- 干净目录：" + sanitize(DEST) + "（从题包目录整树复制，排除 node_modules / dist / .git / 缓存）");
summaryLines.push("- 被测工程：solution/reference/qingli_herbarium");
summaryLines.push("- 解释器：Python 3.12（venv 现场创建）；Node 22 LTS");
summaryLines.push("");
summaryLines.push("| 步骤 | 结果 | 退出码 |");
summaryLines.push("| --- | --- | --- |");
for (const s of steps) {
  summaryLines.push("| " + s.name + " | " + (s.code === 0 ? "成功" : "失败") + " | " + s.code + " |");
}
summaryLines.push("");
summaryLines.push("总退出码：" + (failed ? "非 0（存在失败步骤）" : "0（全部步骤通过）"));
summaryLines.push("");
summaryLines.push("## 各步骤原始输出");
for (const s of steps) {
  summaryLines.push("### " + s.name + "（EXIT=" + s.code + "）");
  summaryLines.push("");
  summaryLines.push("~~~");
  summaryLines.push(s.out.trim() || "(无输出)");
  summaryLines.push("~~~");
  summaryLines.push("");
}
fs.mkdirSync(LOGS, { recursive: true });
fs.writeFileSync(path.join(LOGS, "clean-run-" + LABEL + ".txt"), summaryLines.join("\n") + "\n", "utf8");
process.stdout.write("written: " + path.join(LOGS, "clean-run-" + LABEL + ".txt") + "\n");
process.exitCode = failed ? 1 : 0;
