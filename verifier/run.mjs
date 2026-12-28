#!/usr/bin/env node
// verifier/run.mjs — 青栎标本馆题包验收编排器（黑盒 HTTP + Playwright）
// 用法: node verifier/run.mjs [--app <被验收工程目录>] [--python <解释器>] [--install] [--only all|api|regression|ui] [--logs <目录>] [--skip-build]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const LOOPBACK = [127, 0, 0, 1].join(".");
const ARGS = process.argv.slice(2);

function flag(name) {
  return ARGS.includes(name);
}
function option(name, fallback) {
  const index = ARGS.indexOf(name);
  return index >= 0 && ARGS[index + 1] ? ARGS[index + 1] : fallback;
}

const APP_DIR = path.resolve(option("--app", process.env.QL_APP_DIR || path.join(REPO, "solution", "reference", "qingli_herbarium")));
const PY_OPTION = option("--python", process.env.QL_PYTHON || "python");
const PYTHON = /[\\/]/.test(PY_OPTION) || fs.existsSync(PY_OPTION) ? path.resolve(PY_OPTION) : PY_OPTION;
const LOG_DIR = path.resolve(option("--logs", path.join(REPO, "verification")));
const ONLY = option("--only", "all");
const INSTALL = flag("--install");
const SKIP_BUILD = flag("--skip-build");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const NPX = process.platform === "win32" ? "npx.cmd" : "npx";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "qingli-verify-"));

function sanitize(text) {
  let out = String(text ?? "");
  const pairs = [
    [APP_DIR, "<app>"],
    [REPO, "<repo>"],
    [HERE, "<verifier>"],
    [TMP, "<tmp>"],
  ];
  for (const [needle, replacement] of pairs) {
    out = out.split(needle).join(replacement);
    out = out.split(needle.replaceAll("\\", "/")).join(replacement);
  }
  out = out.replace(/https?:\/\/[^\s"'<>)]+/g, "<url>");
  out = out.replace(/[A-Za-z]:[\\/][^\s"'<>|]+/g, "<path>");
  out = out.replace(/\b[0-9a-f]{40,}\b/gi, "<sha>");
  return out;
}

const summary = [];
function emit(line) {
  const clean = sanitize(line);
  process.stdout.write(clean + (clean.endsWith("\n") ? "" : "\n"));
}
function writeLog(name, text) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOG_DIR, name), sanitize(text), "utf8");
}

function runSync(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    cwd: opts.cwd || REPO,
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", ...(opts.env || {}) },
    encoding: "utf8",
    timeout: opts.timeout || 900000,
    maxBuffer: 128 * 1024 * 1024,
    shell: process.platform === "win32" && /\.cmd$/i.test(cmd),
  });
  return {
    code: result.status === null ? 1 : result.status,
    out: `${result.stdout || ""}${result.stderr || ""}`,
    error: result.error ? String(result.error.message || result.error) : "",
  };
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, LOOPBACK, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url, child) {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    if (child.exitCode !== null) throw new Error("API 服务提前退出");
    try {
      const response = await fetch(url + "/api/v1/health");
      if (response.ok) return;
    } catch {
      /* 继续等待 */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("API 服务健康检查超时");
}

function seedDb(dbFile, seedFile) {
  const args = ["-m", "app.seed", "--reset"];
  if (seedFile) args.push("--file", seedFile);
  const result = runSync(PYTHON, args, { cwd: path.join(APP_DIR, "api"), env: { QL_DB_PATH: dbFile }, timeout: 120000 });
  if (result.code !== 0) throw new Error("种子初始化失败: " + sanitize(result.out).slice(-600));
}

async function startServer({ dbFile, seedFile }) {
  seedDb(dbFile, seedFile);
  const port = await freePort();
  const child = spawn(PYTHON, ["-m", "uvicorn", "app.main:app", "--port", String(port)], {
    cwd: path.join(APP_DIR, "api"),
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", QL_DB_PATH: dbFile, QL_WEB_DIST: path.join(APP_DIR, "web", "dist") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    log += String(chunk);
  });
  const url = `http://${LOOPBACK}:${port}`;
  await waitForHealth(url, child);
  return { child, url, log: () => log };
}

async function stopServer(server) {
  const child = server.child;
  if (child.exitCode !== null) return;
  child.kill();
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* 忽略 */
      }
      resolve();
    }, 5000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

const HIDDEN_SEED = path.join(HERE, "fixtures", "hidden_seed.json");
const HIDDEN_KEYS = { reviewer: "hidden-reviewer-key-9f3a", assistant: "hidden-assistant-key-4c7d" };
const DEMO_KEYS = { reviewer: "ql-reviewer-demo", assistant: "ql-assistant-demo" };

async function apiStage() {
  const server = await startServer({ dbFile: path.join(TMP, "hidden.db"), seedFile: HIDDEN_SEED });
  try {
    const result = runSync(PYTHON, ["-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_api_contract.py"], {
      cwd: HERE,
      env: { QL_API_URL: server.url, QL_REVIEWER_KEY: HIDDEN_KEYS.reviewer, QL_ASSISTANT_KEY: HIDDEN_KEYS.assistant },
    });
    return { code: result.code, out: result.out + (result.error ? "\n" + result.error : ""), serverLog: server.log() };
  } finally {
    await stopServer(server);
  }
}

async function regressionStage() {
  const server = await startServer({ dbFile: path.join(TMP, "default-regression.db"), seedFile: null });
  try {
    const result = runSync(PYTHON, ["-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_regression.py"], {
      cwd: HERE,
      env: { QL_API_URL: server.url, QL_REVIEWER_KEY: DEMO_KEYS.reviewer, QL_ASSISTANT_KEY: DEMO_KEYS.assistant },
    });
    return { code: result.code, out: result.out + (result.error ? "\n" + result.error : ""), serverLog: server.log() };
  } finally {
    await stopServer(server);
  }
}

async function uiStage() {
  const server = await startServer({ dbFile: path.join(TMP, "default-ui.db"), seedFile: null });
  try {
    const result = runSync(NPX, ["playwright", "test", "--reporter=line"], {
      cwd: HERE,
      env: { QL_WEB_URL: server.url, QL_API_URL: server.url, QL_REVIEWER_KEY: DEMO_KEYS.reviewer, QL_ASSISTANT_KEY: DEMO_KEYS.assistant },
      timeout: 900000,
    });
    return { code: result.code, out: result.out + (result.error ? "\n" + result.error : ""), serverLog: server.log() };
  } finally {
    await stopServer(server);
  }
}

async function main() {
  emit(`[verify] app=<app> only=${ONLY} install=${INSTALL}`);
  let failed = false;

  if (INSTALL) {
    const steps = [
      { name: "pip install", cmd: PYTHON, args: ["-m", "pip", "install", "--quiet", "-r", path.join(APP_DIR, "api", "requirements-dev.txt")], cwd: REPO },
      { name: "web npm ci", cmd: NPM, args: ["ci", "--no-audit", "--no-fund"], cwd: path.join(APP_DIR, "web") },
      { name: "verifier npm ci", cmd: NPM, args: ["ci", "--no-audit", "--no-fund"], cwd: HERE },
    ];
    for (const step of steps) {
      const result = runSync(step.cmd, step.args, { cwd: step.cwd, timeout: 600000 });
      emit(`[install] ${step.name} EXIT=${result.code}`);
      if (result.code !== 0) {
        emit(result.out);
        failed = true;
      }
    }
  }

  if (!SKIP_BUILD && ONLY !== "api" && ONLY !== "regression") {
    const build = runSync(NPM, ["run", "build"], { cwd: path.join(APP_DIR, "web"), timeout: 600000 });
    emit(`[build] web build EXIT=${build.code}`);
    if (build.code !== 0) {
      emit(build.out);
      failed = true;
    }
  }

  const stages = [];
  if (ONLY === "all" || ONLY === "api") stages.push({ name: "api-contract", file: "verifier-api-contract.txt", run: apiStage });
  if (ONLY === "all" || ONLY === "regression") stages.push({ name: "regression", file: "verifier-regression.txt", run: regressionStage });
  if (ONLY === "all" || ONLY === "ui") stages.push({ name: "ui", file: "verifier-ui.txt", run: uiStage });

  for (const stage of stages) {
    let result;
    try {
      result = await stage.run();
    } catch (error) {
      result = { code: 1, out: "stage crashed: " + String(error && error.message || error), serverLog: "" };
    }
    const passed = result.code === 0;
    if (!passed) failed = true;
    emit(`[stage] ${stage.name} EXIT=${result.code}`);
    writeLog(stage.file, `# stage: ${stage.name}\n# exit: ${result.code}\n` + result.out + (passed ? "" : `\n# server log tail\n${result.serverLog.slice(-4000)}`));
    emit(result.out);
    summary.push(`${stage.name}: EXIT=${result.code}`);
  }

  fs.rmSync(path.join(HERE, "test-results"), { recursive: true, force: true });
  writeLog("verifier-summary.txt", "[verify] app=<app>\n" + summary.join("\n") + "\noverall EXIT=" + (failed ? 1 : 0) + "\n");
  emit(`[verify] overall EXIT=${failed ? 1 : 0}`);
  return failed ? 1 : 0;
}

async function cleanupTmp() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      fs.rmSync(TMP, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

try {
  const code = await main();
  await cleanupTmp();
  process.exit(code);
} catch (error) {
  emit("[verify] fatal: " + String(error && error.stack || error));
  await cleanupTmp();
  process.exit(1);
}