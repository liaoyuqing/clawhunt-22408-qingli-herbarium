# 青栎标本馆 · 著录复核台（初始 workspace / 旧台）

这是虚构植物标本馆的既有工位桌面台：FastAPI + Pydantic + SQLAlchemy + SQLite 后端，React 18 + TypeScript + Vite 前端。它可以在 1440 工位桌面稳定工作，但还没有跨端适配、版本化草稿、幂等审批、冲突合并、离线队列或跨设备续审。

> 全部馆藏、科属、种加词、采集人、采集地、图版均为原创虚构合成内容；演示身份键为合成字符串，不对应真实凭证。

## 旧台已具备（须保留）

- 480 条合成标本（`QL-0001`–`QL-0480`），状态分布 300 待审 / 120 暂存 / 60 已通过。
- 按状态、科属（精确）与采集人（子串）筛选；页码分页每页 24 条（`?page=N` → `{items, page, pageSize, total}`）。
- 选条后查看/编辑 5 个字段（科属、属、种加词、采集人、采集地），暂存草稿或送审通过。
- J / K 切换相邻标本；输入框聚焦时不触发。
- 演示身份：馆员 沈知遥（`X-Reviewer-Key: ql-reviewer-demo`，可写）与助理 陆青禾（`ql-assistant-demo`，只读）；缺失/无效身份 401，只读写接口 403。
- 确定性 1280 宽 SVG 图版（`GET /api/v1/specimens/{id}/image`，忽略 `w`）。

## 旧台已知问题（本题要修）

- 页面固定 `min-width: 1280px` 三栏布局，768 以下横向溢出；按钮 28px、输入 32px、列表行 40px，不满足 44×44 触控目标。
- 图版固定 1280 单图，不随容器与 DPR 变化。
- 列表用 `page` 偏移分页，翻页期间状态变化可能重复/漏条；无 `cursor` / `limit` / `nextCursor`。
- 草稿保存是整行覆盖：无 ETag、无 `If-Match`、无 409 `DRAFT_CONFLICT`，两台设备先后编辑会静默覆盖。
- 送审没有 `commandId` 与幂等回执：重放会再次审批并增加版本。
- 没有 `/api/v1/me/context`，换设备无法恢复最近标本与筛选；没有离线队列与冲突合并界面；移动端没有底部操作抽屉。
- `task/`、`contracts/` 与仓库根 `verifier/` 给出了目标契约与验收器，不在本目录内。

## 运行旧台

在 `workspace/qingli_herbarium/` 目录下：

```powershell
cd api
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m app.seed --reset
cd ..\web
npm ci
npm run build
cd ..
python -m pytest tests
```

旧基线预期 9 例通过；Vitest 2 例通过。启动（端口以 8000 为例，uvicorn 默认只监听回环）：

```powershell
cd api
..\..\..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

FastAPI 同时托管构建好的 `web/dist` 与 `/api/v1/*`，登录页选择演示身份即可。仅前端开发时在 `web/` 运行 `npm run dev`，用环境变量 `QL_API_PROXY` 指向你的 API 源。

## 题目入口

- 任务说明：`task/task.md`
- 三轮反馈、取代项与整合口径：`task/brief/`
- 目标契约（OpenAPI、错误码、行为与样例）：`contracts/`
- 验收器：仓库根 `verifier/`（黑盒 HTTP + Playwright）

## 许可

初始代码与测试 MIT；文档、合成数据与图版 CC BY 4.0（见仓库根 `provenance/`）。
