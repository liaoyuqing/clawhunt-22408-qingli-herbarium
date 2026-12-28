# 任务：青栎标本馆著录复核台 · 跨端适配与版本化协作

## 背景

青栎标本馆是一座虚构植物标本馆（全部馆藏、人名、地点、图版均为原创合成数据）。馆员使用一个 FastAPI + React 的「著录复核台」审阅 480 条标本著录：按状态/科属/采集人筛选、逐条核对并修改 5 个可编辑字段（科属、属、种加词、采集人、采集地）、暂存草稿或送审通过。

现有系统（`workspace/qingli_herbarium/`）只在 1440 工位桌面可用，且存在版本与协作缺陷。三轮真实反馈整理在 `task/brief/`：R1 桌面流程与保留项、R2 768 平板与 390 手机到柜前、R3 两设备并发编辑、断网录入与换机续审。反馈中的取代项与整合口径见 `task/brief/00-integrated.md`。

## 你的任务

在 `workspace/qingli_herbarium/` 上完成改造（可以整体重写前端，但不得更换技术栈：后端 FastAPI + Pydantic + SQLAlchemy + SQLite，前端 React + TypeScript + Vite），使其满足：

1. **R1 保留并完善桌面流程**：480 条标本、状态/科属/采集人筛选、每页 24 条、J/K 选条、5 字段编辑、暂存草稿、送审通过、馆员可写/助理只读；列表翻页改为稳定游标（`cursor`/`limit` → `{items, nextCursor}`），翻页期间状态变化不得重复或漏条。
2. **R2 跨端适配**：320–1920 无横向溢出；≥1280 三栏、768–1279 两栏、≤767 单栏并保证主操作始终可在视口内触达（底部操作抽屉或等效面板）；触控目标 ≥44×44 像素；图版按「容器渲染宽度 × devicePixelRatio」在 320/640/1280 中选最小够用档；桌面快捷键与输入行为不回归；改窗/旋转后选中项与未保存草稿不丢。
3. **R3 版本化与离线协作**：
   - 详情带 ETag；`PUT /api/v1/specimens/{id}/draft` 携带 `If-Match`，过期返回 409 `DRAFT_CONFLICT`，响应附最新标本 `latest` 与冲突字段 `conflictFields`，绝不静默覆盖。
   - 前端在冲突时展示冲突面板：逐字段显示「我的值 / 最新值」，可逐字段选择保留或采用最新值，再「合并并暂存」。
   - `POST /api/v1/specimens/{id}/approve` 携带 `commandId`：同令同体重放返回完全一致的首次回执，只产生一次审核；同令不同体与已通过后再用新令都要被拒绝。
   - 断网时暂存或送审进入本地队列（localStorage），界面显示待重放数量；恢复网络后自动重放，且即使多次触发也只成功写入一次。
   - `GET/PUT /api/v1/me/context` 保存/恢复最近标本与筛选（按身份隔离），换设备登录后自动回到上次的筛选与标本。
   - 旧功能不坏：筛选、5 字段、暂存/送审、只读权限、J/K 快捷键继续可用。
4. **界面用语与无障碍**：中文界面；区域与控件使用 `task/brief/03-ui-contract.md` 约定的可访问名称与数据钩子，验收器据此做黑盒与几何验收（不锁定 CSS 方案、断点写法、组件层级或状态库）。

## 验收

- 契约：`contracts/openapi.json`、`contracts/behaviour.md`、`contracts/errors.md`、`contracts/auth.md`、`contracts/examples/`。契约与三轮反馈冲突时，以反馈中明确的目标行为为准（见 `00-integrated.md`）。
- 独立验收器：`verifier/`（pytest 黑盒 API 契约/回归 + Playwright 六视口几何、触控、图版、冲突、离线、跨设备）。验收器使用**隐藏种子**（61 条不同标本、不同身份键、含超长采集地与长采集人姓名），因此不得硬编码默认 480 条数据、身份键、条目 id 或文本；hidden seed 通过 `python -m app.seed --reset --file <json>` 灌入，身份键从环境变量读取。
- 运行方式见仓库根 `README.md` 与 `verifier/README.md`：`node verifier/run.mjs --python <你的 Python> --install`。
- 验收器只断言公开 HTTP 状态/数据、可访问名称、可见结果与几何契约；不同正确实现（媒体查询或容器查询、底部抽屉或全屏操作面板、乐观或保守提交、内存或 localStorage 队列）只要行为达标都应通过。

## 约束

- 只用 `workspace/qingli_herbarium/` 内的代码与依赖；不接入真实馆藏/外部服务/账号/密钥，运行期不需要外网。
- 不得修改 `verifier/`、`task/`、`contracts/`、`provenance/` 来规避验收。
- 所有数据为合成虚构内容；不得写入任何真实凭证或个人隐私。
- 交付时保持 `python -m pytest tests`、`npm run typecheck`、`npm test`、`npm run build` 可独立通过，并补全/更新 `tests/` 与 `web/src/**/*.test.ts` 作为你自己的回归基线。

## 提示

- 后端迁移已提供 `api/migrations/001_init.sql`；新增表请追加 `002_*.sql` 并由 `app.migrate.apply_migrations` 顺序执行（`app.seed` 会自动迁移）。
- 种子生成器 `api/app/seed_data.py` 生成 480 条确定性合成标本；请保留 `--reset` / `--hash` / `--file` 行为。
- 图版端点公开可读（`<img>` 不能附加自定义请求头），确定性 SVG 不依赖时间或随机数。
