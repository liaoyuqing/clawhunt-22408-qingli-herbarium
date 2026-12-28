# 青栎标本馆 · 著录复核台跨端适配题包

FastAPI + React·跨端适配（困难）原创全栈题，一题一件。虚构植物标本馆的「著录复核台」从 1440 桌面工位延伸到 768 平板与 390 手机，并补齐版本化草稿、幂等送审、冲突合并、离线单次重放与跨设备续审。

## 题包结构

| 路径 | 作用 | AC |
| --- | --- | --- |
| `task/task.md` | 做题者任务说明（目标、约束、验收方式） | AC1 |
| `task/brief/01-r1.md`、`02-r2.md`、`03-r3.md` | 三轮真实反馈原文与目标 | AC1 |
| `task/brief/00-integrated.md` | 三轮整合口径、取代项、验收器独立性自述 | AC1/AC3 |
| `task/brief/03-ui-contract.md` | 可访问名称、数据钩子与几何/离线行为约定 | AC3/AC4 |
| `workspace/qingli_herbarium/` | 初始 workspace（旧桌面台，可启动、旧测试 9 例通过） | AC1/AC2 |
| `solution/reference/qingli_herbarium/` | 参考成品（完整可运行树） | AC1 |
| `solution/patch.diff`、`solution/README.md` | 初始→参考的完整差异补丁与应用说明 | AC1 |
| `contracts/`（也在两棵树与 workspace 中） | OpenAPI、错误码、行为契约、样例 | AC3 |
| `verifier/` | 独立验收器：pytest 黑盒（隐藏种子 61 条）+ 回归 + Playwright 15 例 | AC3/AC4 |
| `provenance/` | 来源、作者、许可与依赖清单；CC BY 4.0 / OFL 1.1 / MIT 原文 | AC5 |
| `verification/` | 题包体检、干净复跑、验收器输出、错版对照、替代实现通过、原创性记录 | AC1–AC5 |

## 环境与版本

- 实测：Python 3.12.10（代码兼容 3.11+）、Node.js 22.22.2、npm 11.12.1、Playwright 1.66.0（Chromium）。
- 运行期不需要外网、账号、密钥或 Docker；仅 SQLite 与同源 HTTP。首次安装依赖与 Playwright 浏览器需要包仓库访问。
- 所有馆藏、人名、地点、图版与演示身份键均为原创虚构合成内容；详见 `provenance/SOURCES.md`。

## 一键验收（参考解）

在仓库根执行（经你环境的 Python 运行；等号右侧路径按你的虚拟环境位置替换）：

```powershell
python -m venv .venv
node verifier/run.mjs --python .venv\Scripts\python.exe --install --logs verification
```

`--install` 会：安装后端与验收器 Python 依赖 → 在 Web 与 verifier 目录 `npm ci` → 构建 `web/dist` → 灌入隐藏种子/默认种子两次起服 → 跑 `pytest tests/test_api_contract.py`、`pytest tests/test_regression.py`、`npx playwright test`，并把脱敏日志写入 `verification/`。首次使用 Playwright 前需安装浏览器（只需一次）：

```powershell
cd verifier
npx playwright install chromium
cd ..
```

实测输出：API 契约 18 例通过、默认种子回归 5 例通过、UI 15 例通过（总 EXIT=0）；日志 `verification/verifier-api-contract.txt`、`verifier-regression.txt`、`verifier-ui.txt`、`verifier-summary.txt`。题包体检与干净复跑见 `verification/ac1-package.txt`、`ac2-clean-run.txt`、`ac3-verifier.txt`、`ac4-negative.txt`、`ac4-alternative.txt`、`ac5-uniqueness.txt`。

## 自己跑参考解或初始 workspace

见 `solution/reference/qingli_herbarium/README.md` 与 `workspace/qingli_herbarium/README.md`。要点：`cd api` 后 `python -m app.seed --reset`、`python -m uvicorn app.main:app --port 8000`（端口示例）；`cd web` 后 `npm ci && npm run build`，FastAPI 会托管构建产物与 `/api/v1/*`。

## 许可

代码与测试 MIT（`LICENSE`、`provenance/licenses/MIT.txt`）；任务文本、反馈、契约、文档、合成数据与图版 CC BY 4.0（`provenance/licenses/CC-BY-4.0.txt`），明示允许 AI 模型训练、评测与改写；`provenance/licenses/OFL-1.1.txt` 供自托管 OFL 字体时保留。逐项清单见 `provenance/`。
