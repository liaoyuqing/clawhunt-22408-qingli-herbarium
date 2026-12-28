# 青栎标本馆 · 著录复核台（参考解）

虚构植物标本馆的馆藏著录复核台：FastAPI + Pydantic + SQLAlchemy + SQLite 后端，React 18 + TypeScript + Vite 前端。旧台（见 `workspace/qingli_herbarium/`）只能在 1440 工位桌面使用；本目录是完成跨端适配、版本化草稿、幂等送审、冲突合并、离线重放与跨设备续审的参考实现。

> 全部馆藏、科属、种加词、采集人、采集地、图版为原创虚构合成内容，不对应真实标本、真实馆藏编号、真实地点或个人；演示身份键为合成字符串。

## 目录

| 路径 | 内容 |
| --- | --- |
| `api/app/` | `main.py` 装配、`models.py` ORM、`schemas.py` 契约模型、`seed_data.py` 480 条合成种子、`migrate.py` SQL 迁移器、`security.py` 身份依赖、`routes/` 路由 |
| `api/migrations/` | `001_init.sql` 旧台表；`002_versioned_workflow.sql` 幂等审批回执与跨设备上下文表 |
| `web/src/` | `App.tsx` 工作台、`api.ts` 请求层、`types.ts` 类型与常量、`lib/responsive.ts` 图版选档、`lib/merge.ts` 逐字段合并、`lib/outbox.ts` 离线队列、`styles.css` 响应式样式 |
| `web/src/lib/*.test.ts` | Vitest 单测：选档、合并、队列规则（共 10 例） |
| `contracts/` | 目标契约：OpenAPI、错误码、行为说明、样例（与初始 workspace 同一份） |
| `tests/` | 更新后的基线测试（10 例，TestClient 黑盒） |
| `pytest.ini` | 测试根配置 |

## 环境要求

- Python 3.11+（本次实测 3.12.10），可创建虚拟环境、可访问包仓库安装 `api/requirements-dev.txt`。
- Node.js 22 LTS（本次实测 22.22.2）与 npm；Playwright 验收另需 Chromium（见仓库根 `verifier/README.md`）。
- 运行期不需要外网、账号或密钥；仅 SQLite 与同源 HTTP。

## 安装、启动与复现

在 `qingli_herbarium/` 目录下：

```powershell
cd api
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m app.seed --reset
cd ..\web
npm ci
npm run build
cd ..
```

启动服务（在 `qingli_herbarium/` 目录，uvicorn 默认只监听本机回环地址，端口以 8000 为例）：

```powershell
cd api
..\..\..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

更通用的写法是 `cd api` 后用你环境里的 Python 运行 `python -m uvicorn app.main:app --port 8000`。服务会同时托管 `web/dist`（若已构建）与 `/api/v1/*`；浏览器打开你终端显示的地址即可进入登录页（演示身份：馆员 沈知遥 / 助理 陆青禾）。

只跑前端开发服务器时：在 `web/` 执行 `npm run dev`，并通过环境变量 `QL_API_PROXY` 指向已启动的 API 源（由你的环境决定协议、主机与端口；不要写进仓库）。

```powershell
npm run dev
```

### 测试与构建

```powershell
cd web
npm run typecheck
npm test
npm run build
cd ..
python -m pytest tests
```

预期：typecheck 通过；Vitest 3 个文件 10 例通过；Vite 构建产出 `web/dist`；基线 pytest 10 例通过。仓库根 `README.md` 给出独立验收器 `verifier/run.mjs` 的一键命令。

### 种子工具

- `python -m app.seed --reset`：清空并写入 480 条合成标本与 2 个演示身份；重复执行得到同一数据。
- `python -m app.seed --hash`：打印 `specimens=480 users=2 digest=<16 位十六进制>`，用于核对两次重置的确定性。
- `python -m app.seed --reset --file <种子 JSON>`：导入自定义用户与标本（验收器用隐藏种子验证未硬编码默认数据）。

## 参考实现要点

| 需求 | 落地 |
| --- | --- |
| R1 桌面流程保留 | 筛选、`limit=24` 稳定游标、J/K 选条（输入框聚焦时不触发）、5 字段编辑、暂存、送审、只读助理、已通过锁定 |
| R2 跨端 | ≥1280 三栏；768–1279 两栏；≤767 单栏 + 底部操作抽屉；全部交互控件 ≥44×44；图版按容器渲染宽 × DPR 选 320/640/1280；320–1920 无横向溢出；改窗/旋转保留选中与未保存草稿 |
| R3 版本与离线 | 草稿 PUT 带 `If-Match`，过期返回 409 `DRAFT_CONFLICT`（`latest` + `conflictFields`）；冲突面板逐字段选择后合并暂存；送审带 `commandId` 幂等；断网写入进入 localStorage outbox，恢复在线后自动重放且只成功一次；`GET/PUT /api/v1/me/context` 保存最近标本与筛选 |
| 图版 | 确定性 SVG，320/640/1280 三档，公开可读，无脚本/外链 |

## 数据、来源与许可

- 代码与测试：MIT（见仓库根 `provenance/licenses/MIT.txt`）。
- 任务书、三轮反馈、契约文档、合成标本数据、SVG 图版与界面文案：CC BY 4.0（见 `provenance/licenses/CC-BY-4.0.txt`），覆盖 AI 模型训练、评测与改写。
- 页面使用系统字体栈，不打包任何字体文件；如需自托管 OFL 字体，请保留随附的 OFL 1.1 原文（`provenance/licenses/OFL-1.1.txt`）。
- 逐文件来源、第三方依赖与许可证清单见 `provenance/`。
