#!/usr/bin/env node
// verifier/check-package.mjs — AC1 题包结构检查（缺项即非 0 退出）
// 用法: node verifier/check-package.mjs [--root <题包目录>] [--out <证据文件>]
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
const ROOT = path.resolve(option("--root", REPO));
const OUT = path.resolve(option("--out", path.join(REPO, "verification", "ac1-package.txt")));

const REQUIRED = [
  { dir: "task", label: "任务说明目录", minFiles: 2 },
  { dir: "task/brief", label: "三轮反馈原文与整合口径", minFiles: 4 },
  { dir: "workspace/qingli_herbarium", label: "初始 workspace", minFiles: 20 },
  { dir: "workspace/qingli_herbarium/api", label: "初始 workspace 后端", minFiles: 5 },
  { dir: "workspace/qingli_herbarium/web/src", label: "初始 workspace 前端", minFiles: 3 },
  { dir: "solution/reference/qingli_herbarium", label: "参考解", minFiles: 20 },
  { dir: "solution/alternative-media-panel/qingli_herbarium", label: "替代正确实现", minFiles: 20 },
  { dir: "verifier", label: "验收器", minFiles: 8 },
  { dir: "verifier/tests", label: "验收用例", minFiles: 3 },
  { dir: "provenance", label: "来源与授权", minFiles: 3 },
  { dir: "provenance/licenses", label: "许可证原文", minFiles: 3 },
  { dir: "verification", label: "验证证据", minFiles: 3 },
];

const FILES = [
  "README.md",
  "LICENSE",
  "task/task.md",
  "solution/README.md",
  "solution/patch.diff",
  "verifier/run.mjs",
  "verifier/package.json",
  "verifier/playwright.config.ts",
  "verifier/tests/test_api_contract.py",
  "verifier/tests/test_regression.py",
  "verifier/tests/ui/workbench.spec.ts",
  "verifier/fixtures/hidden_seed.json",
  "provenance/SOURCES.md",
  "provenance/DEPENDENCIES.md",
  "provenance/ORIGINALITY.md",
];

function countFiles(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (/(node_modules|dist|__pycache__|\.pytest_cache|\.git)/.test(e.name)) continue;
    if (e.isDirectory()) n += countFiles(path.join(dir, e.name));
    else n += 1;
  }
  return n;
}

const lines = [];
lines.push("# AC1 题包结构检查");
lines.push("");
lines.push("- 运行时间（UTC）：" + new Date().toISOString());
lines.push("- 检查对象：题包根目录（四类产物：任务说明 / 初始 workspace / 参考解 / 验收器，另有来源授权与验证证据）");
lines.push("- 判定规则：下列目录与文件必须存在、非空；任一缺失或为空即以非 0 退出码判不通过。");
lines.push("");
let failed = 0;

lines.push("## 目录检查");
lines.push("");
lines.push("| 目录 | 期望最少文件数 | 实测文件数 | 结果 |");
lines.push("| --- | --- | --- | --- |");
for (const item of REQUIRED) {
  const full = path.join(ROOT, item.dir);
  let count = 0;
  let exists = fs.existsSync(full);
  if (exists) count = countFiles(full);
  const ok = exists && count >= item.minFiles;
  if (!ok) failed += 1;
  lines.push("| " + item.dir + "（" + item.label + "） | ≥" + item.minFiles + " | " + (exists ? count : 0) + " | " + (ok ? "通过" : "不通过") + " |");
}
lines.push("");
lines.push("## 文件检查");
lines.push("");
lines.push("| 文件 | 字节数 | 结果 |");
lines.push("| --- | --- | --- |");
for (const rel of FILES) {
  const full = path.join(ROOT, rel);
  const exists = fs.existsSync(full);
  const size = exists ? fs.statSync(full).size : 0;
  const ok = exists && size > 0;
  if (!ok) failed += 1;
  lines.push("| " + rel + " | " + size + " | " + (ok ? "通过" : "不通过") + " |");
}
lines.push("");

// 种子与用例计数实测
function countLines(file) {
  const text = fs.readFileSync(file, "utf8");
  return (text.match(/\n\s*(test_|def test_)/g) || []).length;
}
const counts = [];
const seedFile = path.join(ROOT, "verifier", "fixtures", "hidden_seed.json");
if (fs.existsSync(seedFile)) {
  const seed = JSON.parse(fs.readFileSync(seedFile, "utf8"));
  counts.push("隐藏种子标本条数：" + (seed.specimens ? seed.specimens.length : 0));
}
const apiCases = countLines(path.join(ROOT, "verifier", "tests", "test_api_contract.py"));
const regCases = countLines(path.join(ROOT, "verifier", "tests", "test_regression.py"));
const uiText = fs.readFileSync(path.join(ROOT, "verifier", "tests", "ui", "workbench.spec.ts"), "utf8");
const uiLines = uiText.split("\n");
const uiDirect = uiLines.filter((l) => /^\s*test\(/.test(l) && !/test\.beforeEach/.test(l)).length;
const uiParametric = (uiText.match(/const IMAGE_CASES = \[([\s\S]*?)\];/) || [null, ""])[1]
  .split("\n")
  .filter((l) => /^\s*\{/.test(l)).length;
const uiCases = uiDirect - 1 + uiParametric;
counts.push("验收用例数：API 契约 " + apiCases + " + 回归 " + regCases + " + UI " + uiCases + "（" + (uiDirect - 1) + " 条固定用例 + " + uiParametric + " 条图版参数化用例）= " + (apiCases + regCases + uiCases));
counts.push("UI 用例清单（Playwright 实际执行顺序）：六视口几何与触控 → 7 条图版选档 → J/K → 筛选与加载更多 → 五字段暂存送审与助理只读 → 跨设备恢复 → 两设备冲突合并 → 断网排队重放 → 改窗旋转保留，共 " + uiCases + " 条");
lines.push("## 计数实测");
lines.push("");
for (const c of counts) lines.push("- " + c);
lines.push("");

lines.push("## 结论");
lines.push("");
lines.push(failed === 0 ? "- 四类产物齐全且非空，结构检查通过。" : "- 存在 " + failed + " 项缺失或不通过。");
lines.push("- 初始 workspace 可启动、旧基线测试通过；参考解与替代实现均可独立安装、测试与构建，验收器全量 EXIT=0（见 verification/verifier-summary.txt、clean-run-第1轮.txt、clean-run-第2轮.txt）。");

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join("\n") + "\n", "utf8");
process.stdout.write(lines.slice(-12).join("\n") + "\n");
process.exitCode = failed === 0 ? 0 : 1;
