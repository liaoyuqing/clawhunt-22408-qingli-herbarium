# 行为契约（实现无关）

## 列表 `GET /api/v1/specimens`
- 查询参数：`status`（`pending` | `draft` | `approved`）、`family`（精确匹配科属）、`collector`（子串匹配，拉丁字符大小写不敏感）、`cursor`（不透明游标）、`limit`（默认 24，范围 1–24，越界 422）。
- 排序：`id` 升序，跨页稳定；响应 `{items, nextCursor}`，`nextCursor` 在还有后续条目时是非空不透明字符串，最后一页为 `null`；`cursor` 无效时 400。
- 筛选条件与游标可组合；翻页期间对某条标本做状态变更不得让前一页条目重复出现。

## 详情 `GET /api/v1/specimens/{id}`
- 响应体字段：`id, accessionNo, family, genus, species, collector, locality, collectionDate, status, version, updatedAt, updatedBy, approvedAt, approvedBy`。
- 响应头 `ETag`（带引号的强 ETag，不透明）；同一版本稳定，任意写入后必须变化。
- 请求头 `If-None-Match` 与当前 ETag 匹配时返回 304 且无响应体。

## 草稿 `PUT /api/v1/specimens/{id}/draft`
- 请求体恰好包含 5 个可编辑字段：`family, genus, species, collector, locality`（缺字段、空值、超长、额外字段 → 422，且不落库）。
- 必须携带 `If-Match`（取自最近一次详情/写入响应的 ETag）。缺失 → 428；与当前 ETag 不一致 → 409 `DRAFT_CONFLICT`，响应附 `latest`（最新标本对象）与 `conflictFields`（请求值与最新值不同的字段数组，至少包含被另一设备改动的字段）；冲突请求不得写入任何字段、不得增加版本号。
- 成功：写入 5 个字段；`pending` → `draft`（`draft` 保持）；`version` 加一；`updatedAt/updatedBy` 更新；响应 200 带新 `ETag` 与最新标本体；记录一条 `draft_saved` 审核事件。
- 已通过审核的标本拒绝写入（409 `ALREADY_APPROVED`）。

## 送审 `POST /api/v1/specimens/{id}/approve`
- 请求体：`{commandId: string, note?: string}`；`commandId` 必填非空，否则 422。
- 成功：状态置 `approved`，`version` 加一，生成首次回执 `{specimenId, commandId, status, version, approvedAt, approvedBy, auditId, note}`，恰好一条 `approved` 审核事件；响应 200/201。
- 幂等：同一标本、同一 `commandId`、同一 `note`（含二者都为空）的重复请求必须返回与首次完全相同的回执（逐字段相等，含 `version`、`approvedAt`、`auditId`），不新增审核事件、不再增加版本号、不改变 `approvedAt`。
- 同一 `commandId` 但 `note` 不同 → 409 `COMMAND_ID_CONFLICT`，不写入。
- 标本已 `approved` 时使用新的 `commandId` → 409 `ALREADY_APPROVED`，不写入。
- 待审/暂存标本均可直接送审（送审前如有未保存修改，由前端先带 If-Match 暂存再送审）。

## 图版 `GET /api/v1/specimens/{id}/image?w=320|640|1280`
- 公开可读（不需要身份头）；`w` 必须是 320、640、1280 之一，否则 400/422。
- 返回 `image/svg+xml`，根节点 `width="W"`、`height="W×3/4"`；确定性：同一标本同一宽度逐字节一致，不同宽度内容不同；不含脚本、外部图片或外链。
- 前端图版选档：`need = ceil(容器渲染宽度 × devicePixelRatio)`，选择 320/640/1280 中最小满足 `>= need` 的一档；`need > 1280` 时封顶 1280。窗口尺寸、方向或 DPR 变化后必须重新选档。

## 跨设备上下文 `GET/PUT /api/v1/me/context`
- 以身份键隔离；读写本人最近标本 `lastSpecimenId` 与筛选 `filters: {status, family, collector}`（每项可为 null）。
- `PUT` 全量覆盖并返回保存后的对象（附 `updatedAt`）；`lastSpecimenId` 必须指向存在的标本，否则 422。新身份首次 `GET` 返回空上下文（`lastSpecimenId: null`、筛选全 null）。
- 上下文存于服务端数据库，跨浏览器/设备可恢复；一台设备选择标本或修改筛选后应在短时间内落库，另一台设备登录后自动恢复筛选值与该标本详情。

## 交互契约（供验收器复用）
见 `task/brief/03-ui-contract.md`：区域/按钮/表单的可访问名称、`data-status`、`[data-role="outbox"]`、`[role="alertdialog"][aria-label="草稿冲突"]` 等是公开行为约定，不是某一实现的内部结构。
