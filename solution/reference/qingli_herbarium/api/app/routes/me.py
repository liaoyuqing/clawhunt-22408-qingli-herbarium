"""当前身份与跨设备续审上下文。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import Specimen, User, UserContext
from ..schemas import ContextFilters, ContextIn, ContextOut, MeOut
from ..security import current_user
from ..util import now_iso

router = APIRouter()


def _context_out(ctx: UserContext | None) -> ContextOut:
    if ctx is None:
        return ContextOut(last_specimen_id=None, filters=ContextFilters(), updated_at=None)
    return ContextOut(
        last_specimen_id=ctx.last_specimen_id,
        filters=ContextFilters(status=ctx.status_filter, family=ctx.family_filter, collector=ctx.collector_filter),
        updated_at=ctx.updated_at,
    )


@router.get("/me", response_model=MeOut)
def me(user: User = Depends(current_user)) -> User:
    return user


@router.get("/me/context", response_model=ContextOut)
def get_context(user: User = Depends(current_user), db: Session = Depends(get_db)) -> ContextOut:
    return _context_out(db.get(UserContext, user.id))


@router.put("/me/context", response_model=ContextOut)
def put_context(payload: ContextIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> ContextOut:
    if payload.last_specimen_id is not None and db.get(Specimen, payload.last_specimen_id) is None:
        raise ApiError(
            422,
            "INVALID_CONTEXT",
            "lastSpecimenId 指向不存在的标本",
            fields=[{"loc": "body.lastSpecimenId", "msg": "unknown specimen"}],
        )
    ctx = db.get(UserContext, user.id)
    if ctx is None:
        ctx = UserContext(user_id=user.id, updated_at=None)
        db.add(ctx)
    ctx.last_specimen_id = payload.last_specimen_id
    ctx.status_filter = payload.filters.status
    ctx.family_filter = payload.filters.family
    ctx.collector_filter = payload.filters.collector
    ctx.updated_at = now_iso()
    db.commit()
    return _context_out(ctx)
