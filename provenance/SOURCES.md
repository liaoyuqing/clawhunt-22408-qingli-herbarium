# 来源与授权说明

本仓库全部内容为原创制作或公开许可依赖，不含真实馆藏数据、真实标本影像、真实馆藏编号、个人隐私、有效凭证或无权对外交付的第三方素材。制作时间：2026-12-28。

## 逐区域来源、作者、许可与授权范围

| 区域 | 具体路径 | 作者/来源 | 许可 | AI 训练/评测/改写 |
| --- | --- | --- | --- | --- |
| 任务说明与三轮反馈 | `task/task.md`、`task/brief/*.md` | 交付方原创撰写（虚构客户反馈文体） | CC BY 4.0 | 明示允许 |
| 契约与样例 | `contracts/openapi.json`、`behaviour.md`、`errors.md`、`auth.md`、`examples/` | 交付方原创；OpenAPI 由参考实现 `app.openapi()` 导出 | CC BY 4.0 | 明示允许 |
| 初始 workspace 代码与测试 | `workspace/qingli_herbarium/**`（API、Web、契约副本、旧基线测试） | 交付方原创编写 | MIT（代码/测试）；契约文档 CC BY 4.0 | 明示允许 |
| 参考解代码与测试 | `solution/reference/qingli_herbarium/**`、`solution/patch.diff`、`solution/README.md` | 交付方原创编写；补丁由初始→参考的差异生成 | MIT（代码/测试）；README CC BY 4.0 | 明示允许 |
| 合成标本与身份种子 | `api/app/seed_data.py` 及隐藏种子 `verifier/fixtures/hidden_seed.json` | 交付方以确定性算法原创生成（科属、属名、种加词、24 个采集人姓名、12 处采集地、馆藏编号 `QL-####`/`HQL-###` 均为虚构） | CC BY 4.0（数据）；生成器代码 MIT | 明示允许 |
| 合成图版 | `api/app/routes/specimens.py` 中的 `render_plate_svg` 运行时生成 | 交付方原创参数化矢量图形，无外部图片、字体或图标 | CC BY 4.0（产物）；代码 MIT | 明示允许 |
| 验收器 | `verifier/**`（pytest 用例、Playwright 用例、隐藏种子、编排脚本） | 交付方依据任务与契约独立编写；不导入被测工程代码 | MIT | 明示允许 |
| 验证记录 | `verification/**` | 由仓库内命令真实运行后收集，路径与 URL 已脱敏为固定标记 | CC BY 4.0 | 明示允许 |
| 来源与许可文本 | `provenance/**`、`LICENSE` | 交付方整理；CC BY 4.0 与 OFL 1.1 原文取自官方发布文本，MIT 为通用许可文本 | CC BY 4.0（说明）；许可原文归各自发布方 | 许可原文按其自身条款 |

## 授权声明

- 代码与测试（MIT）：允许使用、复制、修改、合并、发布、再许可与销售，须保留版权与许可声明。
- 任务书、反馈、契约、文档、合成数据与图版产物（CC BY 4.0）：允许复制、再分发、改编、商业使用，须署名并保留许可与来源说明；**明确覆盖 AI 模型训练、评测与输出改写**。
- 无真实馆藏、无真实人物、无真实地点坐标、无有效凭证；两个演示身份键 `ql-reviewer-demo`、`ql-assistant-demo` 及隐藏种子身份键均为合成字符串，不对应任何真实服务。
- 未使用第三方图片、图标、音频、视频、字体文件或数据集。界面仅用系统字体栈；如后续自托管 OFL 字体，须保留 `provenance/licenses/OFL-1.1.txt` 原文并标注版权与保留字体名。

## 依赖许可

第三方包仅作为构建/运行依赖使用，未修改其源码，许可证归各自作者；清单见 `provenance/DEPENDENCIES.md`。安装时按各自许可随包分发其许可文件。
