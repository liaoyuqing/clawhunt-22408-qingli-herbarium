# 错误体与错误码

所有非 2xx 响应都是 JSON 对象，至少包含 `code` 与 `message` 两个字符串字段，可附带上文字段（如 `fields`、`latest`、`conflictFields`、`currentVersion`、`etag`）。

| HTTP | code | 触发条件 | 附加字段 |
| --- | --- | --- | --- |
| 400 | `INVALID_CURSOR` | `cursor` 无法解码或格式不符 | — |
| 400 | `INVALID_IMAGE_WIDTH` | `w` 缺失或不是 320/640/1280 | — |
| 401 | `UNAUTHENTICATED` | 缺少或无效的 `X-Reviewer-Key` | — |
| 403 | `FORBIDDEN_ROLE` | 只读身份调用草稿/送审写接口 | — |
| 404 | `SPECIMEN_NOT_FOUND` | 标本 id 不存在 | — |
| 404 | `NOT_FOUND` | 未知路由 | — |
| 409 | `DRAFT_CONFLICT` | `If-Match` 与当前 ETag 不一致 | `latest`（最新标本对象）、`conflictFields`（本次请求与最新值不同的可编辑字段名数组）、`currentVersion`、`etag` |
| 409 | `ALREADY_APPROVED` | 对已通过审核的标本：用新 `commandId` 再次送审，或携带当前 ETag 暂存草稿 | — |
| 409 | `COMMAND_ID_CONFLICT` | 同一标本的同一 `commandId` 携带了不同的 `note` | — |
| 422 | `VALIDATION_ERROR` | 请求体/查询参数不符合 Pydantic 契约（空值、超长、limit 越界、非法 status、非法 JSON 等） | `fields`（`loc` 与 `msg` 数组） |
| 422 | `INVALID_CONTEXT` | `lastSpecimenId` 指向不存在的标本 | `fields` |
| 428 | `PRECONDITION_REQUIRED` | 草稿写入缺少 `If-Match` | — |

字段上限（写入草稿时校验，去除首尾空白后非空）：`family` ≤ 60、`genus` ≤ 80、`species` ≤ 120、`collector` ≤ 80、`locality` ≤ 1000 字符。`commandId` 1–128 字符且去除空白后非空；`note` ≤ 280 字符，空白会被归一为 `null`。
