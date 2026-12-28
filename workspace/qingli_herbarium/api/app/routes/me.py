"""当前身份。"""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..models import User
from ..schemas import MeOut
from ..security import current_user

router = APIRouter()


@router.get("/me", response_model=MeOut)
def me(user: User = Depends(current_user)) -> User:
    return user
