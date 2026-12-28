"""FastAPI 应用装配：API 路由 + 可选的已构建前端静态托管。"""
from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from .errors import install_error_handlers
from .routes import health, me, specimens

APP_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = APP_ROOT.parent

app = FastAPI(
    title="青栎标本馆著录复核 API",
    description="虚构标本馆的跨端著录复核契约：游标列表、ETag 草稿、幂等审批、响应式图版与跨设备上下文。",
    version="1.0.0",
    openapi_url="/api/v1/openapi.json",
    docs_url=None,
    redoc_url=None,
)
install_error_handlers(app)
app.include_router(health.router, prefix="/api/v1")
app.include_router(specimens.router, prefix="/api/v1")
app.include_router(me.router, prefix="/api/v1")


def _web_dist() -> Path:
    raw = os.environ.get("QL_WEB_DIST")
    return Path(raw) if raw else PROJECT_ROOT / "web" / "dist"


_dist = _web_dist()
if _dist.is_dir():
    app.mount("/", StaticFiles(directory=str(_dist), html=True), name="web")
