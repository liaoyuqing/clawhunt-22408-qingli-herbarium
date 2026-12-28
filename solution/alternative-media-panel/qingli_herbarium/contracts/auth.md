# 身份与权限契约

- 所有 `/api/v1/*` 接口（除 `GET /api/v1/health` 与 `GET /api/v1/specimens/{id}/image`）都要求请求头 `X-Reviewer-Key`。
- 演示身份（合成数据，非真实凭证）：
  - 馆员（role=`reviewer`）：沈知遥，`X-Reviewer-Key: ql-reviewer-demo`，可读、可暂存草稿、可送审。
  - 助理（role=`assistant`）：陆青禾，`X-Reviewer-Key: ql-assistant-demo`，只读；写接口返回 403 `FORBIDDEN_ROLE`。
- 缺失或无效身份键返回 401 `UNAUTHENTICATED`。
- 自定义种子文件可定义不同名称与身份键；接口行为不依赖固定身份键。
- 图版端点按资源地址公开读取（`<img>` 无法附带自定义请求头），内容为确定性合成 SVG，不含真实馆藏信息。
