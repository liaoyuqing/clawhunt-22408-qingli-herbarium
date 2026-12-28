"""演示身份鉴权：X-Reviewer-Key 请求头，馆员可写、助理只读。"""
from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .errors import ApiError
from .models import User

WRITE_ROLE = "reviewer"


def current_user(
    x_reviewer_key: Annotated[str | None, Header(alias="X-Reviewer-Key")] = None,
    db: Session = Depends(get_db),
) -> User:
    key = (x_reviewer_key or "").strip()
    if not key:
        raise ApiError(401, "UNAUTHENTICATED", "缺少 X-Reviewer-Key 请求头")
    user = db.scalar(select(User).where(User.login_key == key))
    if user is None:
        raise ApiError(401, "UNAUTHENTICATED", "身份键无效")
    return user


def require_reviewer(user: User = Depends(current_user)) -> User:
    if user.role != WRITE_ROLE:
        raise ApiError(403, "FORBIDDEN_ROLE", "当前身份为只读，不能暂存草稿或送审")
    return user
