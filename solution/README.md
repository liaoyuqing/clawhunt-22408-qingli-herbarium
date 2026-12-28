# 参考解说明

`reference/qingli_herbarium/` 是完成全部三轮反馈的完整参考成品树（与 `workspace/qingli_herbarium/` 同构，可独立安装、启动、测试与构建）。

## 如何从初始 workspace 得到参考解

`patch.diff` 是初始树到参考树的完整文本差异（新增/删除/修改，含 `web/src/lib/*` 新模块与 `api/migrations/002_versioned_workflow.sql`）。在仓库根执行：

```powershell
cd workspace
git apply -p2 --whitespace=nowarn ..\solution\patch.diff
cd ..
```

补丁路径形如 `a/qingli_herbarium/...` 与 `b/qingli_herbarium/...`，因此需在 `workspace/` 目录用 `-p2` 应用（剥离 `a/`、`b/` 两层前缀）。应用后 `workspace/qingli_herbarium/` 与 `reference/qingli_herbarium/` 的文本内容一致（忽略 `node_modules`、`dist` 等构建产物）。仓库按 LF 存储：在 Windows 上 `git apply` 可能按本机 `core.autocrlf` 写出 CRLF，比较或再次打补丁前可用 `git config core.autocrlf false` 或把换行统一为 LF；也可以直接使用 `reference/` 树而不打补丁。

```powershell
cd workspace
git apply --check -p2 ..\solution\patch.diff   # 只检查能否应用
```

## 参考解改了什么

| 模块 | 文件 | 变化 |
| --- | --- | --- |
| 迁移/表 | `api/migrations/002_versioned_workflow.sql`、`api/app/models.py` | 新增 `approve_commands`（唯一约束 specimen_id+command_id、回执 JSON）与 `user_contexts`（按身份存最近标本与筛选） |
| 契约模型 | `api/app/schemas.py` | 列表改 `{items,nextCursor}`；新增 `ApproveIn{commandId,note}`、`ApproveReceipt`、`ContextIn/Out/Filters` |
| 工具 | `api/app/util.py` | ETag 生成/匹配、游标编码/解码（base64url `v1:{id}`）、LIKE 转义 |
| 列表/详情 | `api/app/routes/specimens.py` | 游标+limit（1–24）+组合筛选；ETag 与 `If-None-Match` 304；图版三档确定性 SVG 与宽度校验 |
| 草稿 | 同上 | `If-Match` 必填（428）、过期 409 `DRAFT_CONFLICT`（`latest`/`conflictFields`/`etag`/`currentVersion`）、已通过 409、校验失败 422、成功 version+1 并换 ETag |
| 送审 | 同上 | `commandId` 幂等回执（同令同体逐字段一致、同令异体 409、新令重审 409）；唯一约束 + IntegrityError 兜底 |
| 上下文 | `api/app/routes/me.py` | `GET/PUT /api/v1/me/context`，按用户隔离、未知标本 422 |
| 前端请求层 | `web/src/api.ts` | `If-Match`/`If-None-Match`、409 冲突载荷解析、上下文与 approve 命令体 |
| 前端工作台 | `web/src/App.tsx` | 游标加载更多、J/K 保留、草稿先存后审、冲突面板逐字段合并、localStorage outbox 自动重放、跨设备上下文恢复、图版 ResizeObserver+DPR 选档、移动端单栏视图切换与底部操作抽屉 |
| 前端库 | `web/src/lib/responsive.ts`、`merge.ts`、`outbox.ts` + 3 个 `*.test.ts` | 图版选档纯函数、逐字段合并纯函数、队列入队/去重规则与 10 个 Vitest 用例 |
| 样式 | `web/src/styles.css` | 三/两/单栏网格与 flex、底部抽屉、≥44×44 控件、44–48px 主操作、长文本换行、无外部资源 |
| 基线测试 | `tests/test_baseline.py` | 旧台 9 例升级为参考解 10 例（游标/ETag/冲突/幂等/上下文/选档） |

## 参考解验证结果

- `web`：`npm run typecheck` 通过；Vitest 3 文件 10 例通过；`npm run build` 产出 `dist`（index.html、CSS、JS）。
- `tests/`：pytest 10 例通过。
- 独立验收器：隐藏种子 API 契约 18 例、默认种子回归 5 例、Playwright UI 15 例全部通过，详见 `verification/`。
- 错版对照（初始树与 4 个规避补丁）与替代正确实现（媒体查询 + 全屏操作面板）结果见 `verification/ac4-*.txt`。
