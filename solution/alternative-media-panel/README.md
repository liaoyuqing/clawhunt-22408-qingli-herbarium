# 替代正确实现（验收中立性对照）

`qingli_herbarium/` 是参考解的一份**行为等价、实现不同**的完整树，用于证明验收器不锁定 CSS 方案与交互形态：

- 布局：把参考解的视口 `@media` 断点改为 `@container` 容器查询（`.app-shell { container-type: inline-size }`），断点数值不变（1280 / 768 / 767 / 380）。
- 移动端操作：去掉底部操作抽屉，改为选中标本后右下角悬浮 `操作` 按钮（≥52px 触控），点击打开全屏 `role="dialog"`「操作面板」，内含 `保存草稿` / `送审通过` 与 `关闭`（≥52px）。
- 后端、契约、离线队列、冲突合并、图版选档、跨设备上下文与测试均与参考解一致。

验收方法（把本目录当作被验收工程）：

```powershell
node verifier/run.mjs --app solution\alternative-media-panel\qingli_herbarium --python <你的 Python> --only ui --logs <日志目录>
```

预期：与参考解相同，Playwright 15 例全部通过（验收器的 `openPrimaryActions` 会先找 `保存草稿`，不可见时点击 `操作` 再取面板内按钮；几何只断言三/两/单栏与操作可在视口内触达，不断言必须存在底部抽屉区域）。

实测结果记录在 `verification/ac4-alternative.txt` 与 `verification/verifier-alt-ui.txt`。
