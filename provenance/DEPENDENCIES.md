# 第三方依赖与许可证清单

仅列为直接依赖及关键传递依赖；完整版本锁定见 `workspace/qingli_herbarium/web/package-lock.json`、`solution/reference/qingli_herbarium/web/package-lock.json`、`verifier/package-lock.json` 与 `api/requirements.txt` / `requirements-dev.txt`。以下版本为 2026-12-28 干净环境实测安装版本。

## Python（后端与测试；安装于虚拟环境，不入库）

| 包 | 实测版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| fastapi | 0.169.1 | MIT | HTTP 路由、依赖注入、OpenAPI |
| starlette | 1.11.2 | BSD-3-Clause | ASGI 基础（FastAPI 依赖） |
| uvicorn | 0.58.0 | BSD-3-Clause | ASGI 服务器 |
| SQLAlchemy | 2.1.10 | MIT | ORM 与 SQLite 访问 |
| pydantic | 2.14.4 | MIT | 请求/响应模型与校验 |
| pydantic_core | 2.50.5 | MIT | Pydantic 核心 |
| pytest | 9.2.0 | MIT | 基线测试与验收器 |
| httpx | 0.29.0 | BSD-3-Clause | 验收器 HTTP 客户端 / FastAPI TestClient |
| httpcore | 1.0.9 | BSD-3-Clause | httpx 依赖 |
| anyio | 4.16.0 | MIT | 异步运行时依赖 |
| h11 | 0.16.0 | MIT | HTTP/1.1 依赖 |
| click | 8.5.1 | BSD-3-Clause | uvicorn CLI 依赖 |
| typing_extensions | 4.16.0 | PSF-2.0 | 类型扩展 |
| annotated-types | 0.9.0 | MIT | Pydantic 依赖 |
| pluggy | 1.7.0 | MIT | pytest 依赖 |
| iniconfig | 2.3.1 | MIT | pytest 依赖 |

## Node（Web 构建与单测）

| 包 | 实测版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| react | 18.3.1 | MIT | UI 运行时 |
| react-dom | 18.3.1 | MIT | DOM 渲染 |
| vite | 6.4.6 | MIT | 构建与开发服务器 |
| @vitejs/plugin-react | 4.7.0 | MIT | React 插件 |
| typescript | 5.9.3 | Apache-2.0 | 类型检查与编译 |
| vitest | 3.2.7 | MIT | 单测运行器 |
| @types/react | 18.3.33 | MIT | 类型声明 |
| @types/react-dom | 18.3.7 | MIT | 类型声明 |

## Node（验收器）

| 包 | 实测版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| @playwright/test | 1.66.0 | Apache-2.0 | 浏览器端验收（Chromium） |
| typescript | 5.9.3 | Apache-2.0 | 测试转译 |
| @types/node | 22.20.8 | MIT | 类型声明 |

## 运行时浏览器与系统字体

- Chromium 由 Playwright 按需下载到用户缓存目录，不入库；仅用于本机验收。
- 页面不打包字体文件：正文使用系统字体栈（Georgia / Songti SC / STSong / Segoe UI / PingFang SC / Microsoft YaHei / Noto Sans SC / system-ui / sans-serif），不产生网络请求。`OFL-1.1.txt` 随附供后续自托管 OFL 字体时保留。
- 数据库为 SQLite 文件，运行时生成于所选数据目录，不随仓库分发。
