"""健康检查（匿名可读）。"""
from __future__ import annotations

from fastapi import APIRouter

router = APIRouter()


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "qingli-herbarium", "contract": "v1"}
