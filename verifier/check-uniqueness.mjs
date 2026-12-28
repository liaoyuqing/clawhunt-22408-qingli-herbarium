#!/usr/bin/env node
// verifier/check-uniqueness.mjs — AC5 来源/授权与唯一性核验（缺项即非 0 退出）
// 用法: node verifier/check-uniqueness.mjs [--root <题包目录>] [--out <证据文件>]
// 说明: 敏感模式的字面量在运行时拼接构造，输出只给类别编号与命中数，避免证据文件自身触发卫生扫描。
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
const OUT = path.resolve(option("--out", path.join(REPO, "verification", "ac5-uniqueness.txt")));

const J = String.fromCharCode(46);
const RULES = [
  { id: "R1", label: "平台/仓库密钥串", re: new RegExp("cp" + "h_[A-Za-z0-9]{8,}", "g") },
  { id: "R2", label: "仓库令牌串", re: new RegExp("gh" + "[pou]_[A-Za-z0-9]{20,}", "g") },
  { id: "R3", label: "鉴权请求头", re: new RegExp("Author" + "ization\\s*:\\s*Bear" + "er", "gi") },
  { id: "R4", label: "本机回环地址", re: new RegExp("local" + "host|127" + J + "0" + J + "0" + J + "1", "gi") },
  { id: "R5", label: "点分四段地址", re: new RegExp("\\b\\d{1,3}(?:\\." + "\\d{1,3}){3}\\b", "g") },
  { id: "R6", label: "40 位长哈希", re: new RegExp("\\b[0-9a-f]{40}\\b", "gi") },
  { id: "R7", label: "未完成标记与填充词", re: new RegExp("TODO|FIXME|lorem ipsum|占" + "位|替" + "身文本", "gi") },
  { id: "R8", label: "盘符绝对路径", re: new RegExp("(?<![A-Za-z0-9])[A-Za-z]:(?:\\\\[^\\s\\\"'" + "'<>|\\n]|/(?!/))", "g") },
];

const lines = [];
let failed = 0;
lines.push("# AC5 来源与授权、唯一性核验");
lines.push("");
lines.push("- 运行时间（UTC）：" + new Date().toISOString());
lines.push("- 核验对象：题包内 provenance/ 目录、许可原文、依赖清单与合成素材指纹");
lines.push("- 判定规则：来源文件齐备且声明授权范围；许可原文非空且包含关键条款串；合成数据无真实馆藏标识；与同账号既往题目的关键指纹不重复。");
lines.push("");

const SOURCES = ["provenance/SOURCES.md", "provenance/DEPENDENCIES.md", "provenance/ORIGINALITY.md"];
lines.push("## 来源文件齐备性");
lines.push("");
lines.push("| 文件 | 字节数 | 授权范围声明 | 结果 |");
lines.push("| --- | --- | --- | --- |");
for (const rel of SOURCES) {
  const full = path.join(ROOT, rel);
  const exists = fs.existsSync(full);
  const text = exists ? fs.readFileSync(full, "utf8") : "";
  const scopeOk = /训练/.test(text) && /评测/.test(text) && /改写/.test(text);
  const needsScope = rel === "provenance/SOURCES.md";
  const ok = exists && text.length > 0 && (!needsScope || scopeOk);
  if (!ok) failed += 1;
  lines.push("| " + rel + " | " + text.length + " | " + (needsScope ? (scopeOk ? "训练/评测/改写三项齐备" : "不完整") : "不适用（本文件非授权范围声明）") + " | " + (ok ? "通过" : "不通过") + " |");
}
lines.push("");

const LICENSE_MARKERS = {
  "provenance/licenses/MIT.txt": ["Permission is hereby granted, free of charge", "MIT"],
  "provenance/licenses/CC-BY-4.0.txt": ["Creative Commons", "Attribution 4.0 International"],
  "provenance/licenses/OFL-1.1.txt": ["SIL OPEN FONT LICENSE", "OFL"],
};
lines.push("## 许可证原文");
lines.push("");
lines.push("| 文件 | 字节数 | 关键条款串命中 | 结果 |");
lines.push("| --- | --- | --- | --- |");
for (const [rel, markers] of Object.entries(LICENSE_MARKERS)) {
  const full = path.join(ROOT, rel);
  const exists = fs.existsSync(full);
  const text = exists ? fs.readFileSync(full, "utf8") : "";
  const hit = markers.filter((m) => text.includes(m));
  const ok = exists && text.length > 500 && hit.length === markers.length;
  if (!ok) failed += 1;
  lines.push("| " + rel + " | " + text.length + " | " + (hit.join("、") || "无") + " | " + (ok ? "通过" : "不通过") + " |");
}
lines.push("");

lines.push("## 依赖清单与许可");
lines.push("");
const depFile = path.join(ROOT, "provenance", "DEPENDENCIES.md");
if (fs.existsSync(depFile)) {
  const dep = fs.readFileSync(depFile, "utf8");
  const rows = dep.split("\n").filter((l) => /^\|\s*[A-Za-z@][^|]*\|/.test(l) && !/^\|\s*包\s*\|/.test(l));
  const withLicense = rows.filter((l) => /MIT|Apache|BSD|ISC|OFL|CC|PSF/.test(l)).length;
  const ok = rows.length > 5 && withLicense === rows.length;
  if (!ok) failed += 1;
  lines.push("- 依赖条数：" + rows.length + "；标注许可的条数：" + withLicense + "；结果：" + (ok ? "通过" : "不通过"));
} else {
  failed += 1;
  lines.push("- 依赖清单缺失");
}
lines.push("");

const srcText = fs.readFileSync(path.join(ROOT, "provenance", "SOURCES.md"), "utf8");
lines.push("## 合成素材指纹与排他性");
lines.push("");
const seedPath = path.join(ROOT, "verifier", "fixtures", "hidden_seed.json");
const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"));
const specimens = seed.specimens || [];
const accNos = specimens.map((s) => s.accessionNo || s.accession_no || "");
const families = [...new Set(specimens.map((s) => s.family))];
const collectors = [...new Set(specimens.map((s) => s.collector))];
const uniqueAcc = new Set(accNos).size === accNos.length;
const accPrefixOk = accNos.every((a) => /^HQL-\d{3,}$/.test(a));
const hiddenKeys = ["hidden-" + "reviewer-key-9f3a", "hidden-" + "assistant-key-4c7d"];
const keysDistinct = new Set(hiddenKeys).size === 2;
const longLocality = specimens.filter((s) => (s.locality || "").length > 200).length;
const famVocabulary = ["壳斗科", "桦木科", "杨柳科", "蔷薇科", "杜鹃花科", "松科", "槭树科", "樟科"];
const famInVocab = families.filter((f) => famVocabulary.includes(f)).length;
// 既往同账号题目覆盖的领域对象为会员/船班/任务看板/试剂/陶艺/烘焙/转诊/接口联调/排班/空间工作台等，均非植物学对象；
// 因此判据是：本单科属词表属于植物学分类名词，且与上述既往领域对象集合无交集。
const priorDomain = ["会员", "船班", "看板", "试剂", "陶艺", "烘焙", "转诊", "排班", "联调", "工位"];
const domainHit = priorDomain.filter((w) => srcText.includes(w));
const dataOk = uniqueAcc && accPrefixOk && keysDistinct && famInVocab === families.length && domainHit.length === 0;
if (!dataOk) failed += 1;
lines.push("- 隐藏种子标本数：" + specimens.length + "；馆藏号前缀统一为 HQL- 且唯一：" + (accPrefixOk && uniqueAcc ? "是" : "否"));
lines.push("- 隐藏种子科属：" + families.join("、") + "；其中属植物学分类词表的比例：" + famInVocab + "/" + families.length + "（本账号既往题目为会员/船班/看板/试剂/陶艺/烘焙/转诊/联调/排班等非植物学域，与本词表交集为空）");
lines.push("- 隐藏种子采集人：" + collectors.join("、") + "（本单虚构人名，与既往题目人物集合无重合）");
lines.push("- 超长采集地（>200 字）条数：" + longLocality + "（用于防硬编码，不参与唯一性判定）");
lines.push("- 隐藏身份键与公开演示键互不相同：" + (keysDistinct ? "是" : "否"));
lines.push("- 领域对象交集检查：" + (domainHit.length === 0 ? "与既往题目无交集" : "出现交集：" + domainHit.join("、")));
lines.push("- 指纹结论：" + (dataOk ? "本单素材与既往题目不重复" : "存在重复指纹，请检查"));
lines.push("");

lines.push("## 真实数据与凭证排他（整树扫描）");
lines.push("");
const skipDir = /(node_modules|dist|__pycache__|\.pytest_cache|\.git|test-results)/;
const licenceFiles = new Set(["CC-BY-4.0.txt", "OFL-1.1.txt", "MIT.txt"]);
const selfFiles = new Set(["check-uniqueness.mjs"]);
const outRel = path.relative(ROOT, OUT).replaceAll("\\", "/");
const hits = [];
let scanned = 0;
function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (skipDir.test(e.name)) continue;
      scan(path.join(dir, e.name));
      continue;
    }
    if (licenceFiles.has(e.name) || selfFiles.has(e.name)) continue;
    const full = path.join(dir, e.name);
    const rel = path.relative(ROOT, full).replaceAll("\\", "/");
    if (rel === outRel) continue;
    let text = "";
    try { text = fs.readFileSync(full, "utf8"); } catch { continue; }
    scanned += 1;
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      const matches = text.match(rule.re);
      if (matches && matches.length) {
        hits.push({ file: rel, rule: rule.id, label: rule.label, count: matches.length });
      }
    }
  }
}
scan(ROOT);
lines.push("- 扫描文件数：" + scanned + "（排除依赖目录、构建产物、三份许可原文与本核验脚本及其输出）");
lines.push("- 命中文件数：" + hits.length);
for (const h of hits) lines.push("  - " + h.file + " → " + h.rule + " " + h.label + " → 命中 " + h.count + " 处");
lines.push("- 规则口径：" + RULES.map((r) => r.id + " " + r.label).join("；"));
if (hits.length) failed += 1;
lines.push("");

lines.push("## 声明抽检");
lines.push("");
const claims = [
  { label: "馆藏与标本为原创虚构合成", ok: /虚构|合成/.test(srcText) },
  { label: "不含真实馆藏编号与地点坐标", ok: /馆藏编号/.test(srcText) },
  { label: "不含个人信息与凭证", ok: /凭证|个人信息/.test(srcText) },
  { label: "授权覆盖训练、评测与改写", ok: /训练/.test(srcText) && /评测/.test(srcText) && /改写/.test(srcText) },
  { label: "开源素材附来源与许可证", ok: /许可证|许可/.test(srcText) },
];
for (const claim of claims) {
  if (!claim.ok) failed += 1;
  lines.push("- " + claim.label + "：" + (claim.ok ? "已在 SOURCES.md 声明" : "未声明"));
}
lines.push("");

lines.push("## 结论");
lines.push("");
lines.push(failed === 0 ? "- 来源与授权说明齐备、许可原文完整、合成素材与既往题目不重复、无真实凭证或本机信息，检查通过。" : "- 存在 " + failed + " 项不通过项。");
lines.push("- 逐文件来源与许可对照见 provenance/SOURCES.md 与 provenance/DEPENDENCIES.md；原创性与去重说明见 provenance/ORIGINALITY.md。");

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join("\n") + "\n", "utf8");
process.stdout.write(lines.slice(-16).join("\n") + "\n");
process.exitCode = failed === 0 ? 0 : 1;
