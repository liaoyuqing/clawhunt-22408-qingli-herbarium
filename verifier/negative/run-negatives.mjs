#!/usr/bin/env node
// verifier/negative/run-negatives.mjs — AC4 反向对照：错版/规避实现必须被验收器拒绝。
// 用法: node verifier/negative/run-negatives.mjs --python <解释器> [--out <证据目录>]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const ARGS = process.argv.slice(2);
function option(name, fallback) {
  const i = ARGS.indexOf(name);
  return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : fallback;
}
const PY = option("--python", process.env.QL_PYTHON || "python");
const OUT = path.resolve(option("--out", path.join(REPO, "verification")));
const REF = path.join(REPO, "solution", "reference", "qingli_herbarium");
const INITIAL = path.join(REPO, "workspace", "qingli_herbarium");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "qingli-neg-"));
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const NODE = process.execPath;

function sanitize(text) {
  let out = String(text ?? "");
  for (const [needle, rep] of [[TMP, "<tmp>"], [REPO, "<repo>"], [REF, "<reference>"], [INITIAL, "<initial>"]]) {
    out = out.split(needle).join(rep);
    out = out.split(needle.replaceAll("\\", "/")).join(rep);
  }
  out = out.replace(/https?:\/\/[^\s"'<>)]+/g, "<url>");
  out = out.replace(/[A-Za-z]:[\\/][^\s"'<>|]+/g, "<path>");
  out = out.replace(/\b[0-9a-f]{40,}\b/gi, "<sha>");
  return out;
}

function copyTree(src, dest) {
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (p) => !/(node_modules|dist|__pycache__|\.pytest_cache|test-results)([\\/]|$)/.test(p) && !/[\\/]data([\\/]|$)/.test(p),
  });
}

function linkModules(appDir) {
  const target = path.join(REF, "web", "node_modules");
  const link = path.join(appDir, "web", "node_modules");
  if (fs.existsSync(link)) return;
  try {
    fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
  } catch {
    // 退路：把依赖目录真实复制一份（避免符号链接在清理时误删源目录）
    fs.cpSync(target, link, { recursive: true });
  }
}

function buildWeb(appDir) {
  const web = path.join(appDir, "web");
  if (!fs.existsSync(path.join(web, "node_modules"))) linkModules(appDir);
  const result = spawnSync(NPM, ["run", "build"], {
    cwd: web,
    env: { ...process.env },
    encoding: "utf8",
    timeout: 600000,
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === "win32",
  });
  return { code: result.status ?? 1, out: (result.stdout || "") + (result.stderr || "") };
}

function replaceOnce(file, from, to) {
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error("mutation anchor not found in " + path.basename(file) + ": " + from.slice(0, 60));
  fs.writeFileSync(file, text.replace(from, to), "utf8");
}

function appendCss(appDir, css) {
  const file = path.join(appDir, "web", "src", "styles.css");
  fs.appendFileSync(file, "\n" + css + "\n", "utf8");
}

const SMALL_TARGET_CSS = [
  "/* 反向对照：把触控目标缩回旧台的 28/36px */",
  "button, input, select, textarea { min-height: 28px !important; padding-top: 2px !important; padding-bottom: 2px !important; }",
  ".specimen-row { min-height: 36px !important; }",
  ".specimen-list { gap: 2px !important; }",
  ".load-more { min-height: 28px !important; }",
].join("\n");

const OVERFLOW_CHEAT_CSS = [
  "/* 反向对照：写死三列 + overflow-x:hidden 裁掉横向溢出，不真正做响应式 */",
  "html, body { overflow-x: hidden !important; }",
  "@media (max-width: 1279px) {",
  "  .workspace { display: grid !important; grid-template-columns: 300px minmax(0, 1fr) 360px !important; grid-template-areas: \"list detail plate\" !important; padding: 16px !important; gap: 12px !important; }",
  "  .pane-list, .pane-detail, .pane-plate { display: block !important; }",
  "  .mobile-drawer { display: none !important; }",
  "  .desktop-actions { display: flex !important; }",
  "}",
].join("\n");

const CASES = [
  { name: "neg-initial-api", stage: "api", source: "initial", expected: "初始旧台（不完整实现）API 契约失败" },
  { name: "neg-initial-ui", stage: "ui", source: "initial", expected: "初始旧台 UI 跨端/冲突/离线失败" },
  {
    name: "neg-approve-not-idempotent",
    stage: "api",
    expected: "同 commandId 重放不再返回首次回执",
    mutate: (dir) =>
      replaceOnce(
        path.join(dir, "api", "app", "routes", "specimens.py"),
        "    if existing is not None:\n        if (existing.note or None) != note:",
        "    if existing is not None and False:\n        if (existing.note or None) != note:",
      ),
  },
  {
    name: "neg-stale-overwrite",
    stage: "api",
    expected: "旧 ETag 的草稿静默覆盖最新值",
    mutate: (dir) =>
      replaceOnce(
        path.join(dir, "api", "app", "routes", "specimens.py"),
        "    if not etag_matches(if_match, current_etag):",
        "    if False and not etag_matches(if_match, current_etag):",
      ),
  },
  {
    name: "neg-small-hitbox",
    stage: "ui",
    expected: "移动端触控目标缩到 28/36px",
    mutate: (dir) => appendCss(dir, SMALL_TARGET_CSS),
  },
  {
    name: "neg-overflow-hidden-cheat",
    stage: "ui",
    expected: "overflow-x:hidden + 写死三列规避响应式",
    mutate: (dir) => appendCss(dir, OVERFLOW_CHEAT_CSS),
  },
];

function keyLines(output) {
  const lines = sanitize(output).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const picked = [];
  for (const line of lines) {
    if (/^(FAILED|ERROR) /.test(line) || /failed|passed|✘|×|Error:|expect\(|toBe|toBeVisible|toBeEnabled|timed out/i.test(line)) {
      if (!picked.includes(line)) picked.push(line);
    }
    if (picked.length >= 10) break;
  }
  return picked;
}

const report = [];
report.push("# AC4 反向对照（错版与规避实现必须失败）");
report.push("");
report.push("- 运行时间（UTC）：" + new Date().toISOString());
report.push("- 被验收参考实现：solution/reference/qingli_herbarium（正常应全部通过，见 ac3-verifier.txt）");
report.push("- 本轮共 " + CASES.length + " 个反例；每个反例都由 verifier/run.mjs 实测，期望退出码非 0。");
report.push("- 验收器原始输出已脱敏（URL/路径/长哈希替换为固定标记）后存入 verification/negative/。");
report.push("");
fs.mkdirSync(path.join(OUT, "negative"), { recursive: true });

let allRejected = true;
const verbose = process.env.QL_NEG_VERBOSE === "1";
for (const c of CASES) {
  let appDir;
  let mutation = "无（直接验收初始 workspace 旧台）";
  if (c.source === "initial") {
    appDir = INITIAL;
  } else {
    appDir = path.join(TMP, c.name);
    copyTree(REF, appDir);
    if (c.mutate) c.mutate(appDir);
    linkModules(appDir);
    mutation = c.expected;
  }
  let buildNote = "";
  if (c.stage === "ui") {
    const built = buildWeb(appDir);
    buildNote = "构建 web EXIT=" + built.code;
    if (built.code !== 0) {
      report.push("## " + c.name + " — 未能构建（前置失败）");
      report.push("构建退出码非 0，无法进入 UI 验收，记为未通过反例。");
      fs.writeFileSync(path.join(OUT, "negative", c.name + ".log"), sanitize(built.out), "utf8");
      allRejected = false;
      continue;
    }
  }
  const logs = path.join(TMP, "logs-" + c.name);
  const run = spawnSync(NODE, [path.join(REPO, "verifier", "run.mjs"), "--app", appDir, "--python", PY, "--only", c.stage, "--skip-build", "--logs", logs], {
    cwd: REPO,
    env: { ...process.env },
    encoding: "utf8",
    timeout: 1500000,
    maxBuffer: 128 * 1024 * 1024,
  });
  const output = (run.stdout || "") + (run.stderr || "");
  const exit = run.status ?? 1;
  const rejected = exit !== 0;
  if (!rejected) allRejected = false;
  fs.writeFileSync(path.join(OUT, "negative", c.name + ".log"), sanitize(output), "utf8");
  report.push("## " + c.name);
  report.push("- 阶段：--only " + c.stage + "；" + buildNote);
  report.push("- 变异：" + mutation);
  report.push("- 期望：验收器退出码非 0（拒绝该实现）");
  report.push("- 实测：EXIT=" + exit + (rejected ? " → 已拒绝（符合预期）" : " → 未被拒绝（不符合预期）"));
  report.push("- 关键失败行：");
  for (const line of keyLines(output)) report.push("  - " + line);
  report.push("- 完整脱敏日志：verification/negative/" + c.name + ".log");
  report.push("");
  process.stdout.write(c.name + " -> EXIT=" + exit + (rejected ? " REJECTED-AS-EXPECTED" : " NOT-REJECTED") + "\n");
  if (verbose) process.stdout.write(sanitize(output) + "\n");
}

report.push("## 结论");
report.push(allRejected ? "- " + CASES.length + "/" + CASES.length + " 个反例全部被验收器拒绝（EXIT≠0），符合“不完整实现与规避测试不通过”。" : "- 存在未被拒绝的反例，请检查上方记录。");
report.push("- 对照：同一验收器对参考实现与替代实现均全绿，见 verification/ac3-verifier.txt、verification/ac4-alternative.txt。");
fs.writeFileSync(path.join(OUT, "ac4-negative.txt"), report.join("\n") + "\n", "utf8");
process.stdout.write("report: verification/ac4-negative.txt (allRejected=" + allRejected + ")\n");
// 清理前先摘掉依赖目录联接，避免连带删除参考树的 node_modules
for (const entry of fs.readdirSync(TMP)) {
  const link = path.join(TMP, entry, "web", "node_modules");
  try {
    if (fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link);
  } catch {
    /* 忽略 */
  }
}
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
process.exitCode = allRejected ? 0 : 1;
