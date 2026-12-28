"""标本列表、详情、图版、版本化草稿与幂等送审。"""
from __future__ import annotations

import json
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import Response as PlainResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import ApproveCommand, ReviewEvent, Specimen, User
from ..schemas import (
    EDITABLE_FIELDS,
    STATUSES,
    ApproveIn,
    ApproveReceipt,
    DraftIn,
    SpecimenListOut,
    SpecimenOut,
)
from ..security import current_user, require_reviewer
from ..util import (
    decode_cursor,
    encode_cursor,
    escape_like,
    etag_matches,
    now_iso,
    specimen_etag,
)

router = APIRouter()

PLATE_WIDTHS = (320, 640, 1280)
PALETTES = [
    ("#f4f0e4", "#6c7a45", "#2f361f", "#c9b88a"),
    ("#eef1e8", "#4f7a62", "#22362b", "#b9c7a4"),
    ("#f6efe6", "#8a6a4b", "#3b2d1f", "#d7bfa1"),
    ("#eef0f4", "#54687f", "#222c38", "#bac6d4"),
    ("#f4f1e9", "#7c7a3c", "#34321b", "#d2c993"),
    ("#f1f0ee", "#5d6b5a", "#282d27", "#c1c9bb"),
]


def _get_specimen(db: Session, specimen_id: int) -> Specimen:
    specimen = db.get(Specimen, specimen_id)
    if specimen is None:
        raise ApiError(404, "SPECIMEN_NOT_FOUND", "标本不存在")
    return specimen


def _validate_status(status: str | None) -> str | None:
    if status is None or status == "":
        return None
    if status not in STATUSES:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "status 只能是 pending、draft、approved",
            fields=[{"loc": "query.status", "msg": "invalid status"}],
        )
    return status


@router.get("/specimens", response_model=SpecimenListOut)
def list_specimens(
    status: str | None = None,
    family: str | None = None,
    collector: str | None = None,
    cursor: str | None = None,
    limit: int = Query(default=24, ge=1, le=24),
    _user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> SpecimenListOut:
    status_value = _validate_status(status)
    stmt = select(Specimen)
    if status_value:
        stmt = stmt.where(Specimen.status == status_value)
    if family and family.strip():
        stmt = stmt.where(Specimen.family == family.strip())
    if collector and collector.strip():
        needle = escape_like(collector.strip().lower())
        stmt = stmt.where(Specimen.collector.ilike(f"%{needle}%", escape="\\"))
    if cursor:
        try:
            after_id = decode_cursor(cursor)
        except ValueError:
            raise ApiError(400, "INVALID_CURSOR", "游标无效，请从上一页响应中的 nextCursor 重新开始")
        stmt = stmt.where(Specimen.id > after_id)
    stmt = stmt.order_by(Specimen.id).limit(limit + 1)
    rows = db.scalars(stmt).all()
    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor = encode_cursor(page[-1].id) if has_more and page else None
    return SpecimenListOut(items=[SpecimenOut.model_validate(row) for row in page], next_cursor=next_cursor)


@router.get("/specimens/{specimen_id}", response_model=SpecimenOut)
def get_specimen(
    specimen_id: int,
    request: Request,
    response: Response,
    _user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
    etag = specimen_etag(specimen)
    if_none_match = request.headers.get("if-none-match")
    if if_none_match and etag_matches(if_none_match, etag):
        return PlainResponse(status_code=304, headers={"ETag": etag, "Cache-Control": "no-cache"})
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-cache"
    return SpecimenOut.model_validate(specimen)


@router.put("/specimens/{specimen_id}/draft", response_model=SpecimenOut)
def save_draft(
    specimen_id: int,
    payload: DraftIn,
    request: Request,
    response: Response,
    user: User = Depends(require_reviewer),
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
    if_match = request.headers.get("if-match")
    if not if_match:
        raise ApiError(
            428,
            "PRECONDITION_REQUIRED",
            "缺少 If-Match 请求头；请先读取最新详情与 ETag",
        )
    if specimen.status == "approved":
        raise ApiError(409, "ALREADY_APPROVED", "该标本已通过审核，不能再修改著录")
    current_etag = specimen_etag(specimen)
    if not etag_matches(if_match, current_etag):
        conflict_fields = [
            name for name in EDITABLE_FIELDS if getattr(payload, name) != getattr(specimen, name)
        ]
        raise ApiError(
            409,
            "DRAFT_CONFLICT",
            "草稿基于旧版本，未写入；最新值与冲突字段见响应",
            latest=SpecimenOut.model_validate(specimen).model_dump(by_alias=True),
            conflictFields=conflict_fields,
            currentVersion=specimen.version,
            etag=current_etag,
        )
    for name in EDITABLE_FIELDS:
        setattr(specimen, name, getattr(payload, name))
    if specimen.status == "pending":
        specimen.status = "draft"
    specimen.version += 1
    specimen.updated_at = now_iso()
    specimen.updated_by = user.name
    db.add(
        ReviewEvent(
            specimen_id=specimen.id,
            action="draft_saved",
            actor=user.name,
            note=None,
            command_id=None,
            created_at=specimen.updated_at,
        )
    )
    db.commit()
    db.refresh(specimen)
    response.headers["ETag"] = specimen_etag(specimen)
    response.headers["Cache-Control"] = "no-cache"
    return SpecimenOut.model_validate(specimen)


@router.post("/specimens/{specimen_id}/approve", response_model=ApproveReceipt)
def approve_specimen(
    specimen_id: int,
    payload: ApproveIn,
    response: Response,
    user: User = Depends(require_reviewer),
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
    command_id = payload.command_id
    note = payload.note
    existing = db.scalar(
        select(ApproveCommand).where(
            ApproveCommand.specimen_id == specimen_id,
            ApproveCommand.command_id == command_id,
        )
    )
    if existing is not None:
        if (existing.note or None) != note:
            raise ApiError(409, "COMMAND_ID_CONFLICT", "同一 commandId 已用于内容不同的请求，未执行")
        response.headers["ETag"] = specimen_etag(specimen)
        response.headers["Cache-Control"] = "no-cache"
        return ApproveReceipt.model_validate(json.loads(existing.receipt_json))
    if specimen.status == "approved":
        raise ApiError(
            409,
            "ALREADY_APPROVED",
            "该标本已通过审核；重放请使用首次的 commandId",
        )
    now = now_iso()
    event = ReviewEvent(
        specimen_id=specimen.id,
        action="approved",
        actor=user.name,
        note=note,
        command_id=command_id,
        created_at=now,
    )
    db.add(event)
    db.flush()
    specimen.status = "approved"
    specimen.version += 1
    specimen.updated_at = now
    specimen.updated_by = user.name
    specimen.approved_at = now
    specimen.approved_by = user.name
    receipt = {
        "specimenId": specimen.id,
        "commandId": command_id,
        "status": "approved",
        "version": specimen.version,
        "approvedAt": now,
        "approvedBy": user.name,
        "auditId": event.id,
        "note": note,
    }
    db.add(
        ApproveCommand(
            specimen_id=specimen.id,
            command_id=command_id,
            note=note,
            receipt_json=json.dumps(receipt, ensure_ascii=False, separators=(",", ":")),
            created_at=now,
        )
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(ApproveCommand).where(
                ApproveCommand.specimen_id == specimen_id,
                ApproveCommand.command_id == command_id,
            )
        )
        if existing is not None and (existing.note or None) == note:
            response.headers["ETag"] = specimen_etag(_get_specimen(db, specimen_id))
            return ApproveReceipt.model_validate(json.loads(existing.receipt_json))
        raise ApiError(409, "COMMAND_ID_CONFLICT", "同一 commandId 已用于内容不同的请求，未执行")
    db.refresh(specimen)
    response.headers["ETag"] = specimen_etag(specimen)
    response.headers["Cache-Control"] = "no-cache"
    return ApproveReceipt.model_validate(receipt)


def render_plate_svg(specimen: Specimen, width: int) -> str:
    height = width * 3 // 4
    background, leaf, ink, accent = PALETTES[specimen.id % len(PALETTES)]
    accession = escape(specimen.accession_no)
    family = escape(specimen.family)
    scale = width / 320.0
    left = specimen.id % 3
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}" role="img" aria-label="青栎标本馆合成图版 {accession}">',
        f"<title>青栎标本馆合成图版 {accession}</title>",
        f'<rect width="{width}" height="{height}" fill="{background}"/>',
        f'<circle cx="{160 + left * 6}" cy="112" r="86" fill="{accent}" opacity="0.45"/>',
        f'<g transform="translate({left * 5},0) scale({scale:.4f})">',
        f'<path d="M160 200 C154 152 150 110 160 42" stroke="{ink}" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
        f'<path d="M160 170 C122 160 104 136 100 104 C130 108 152 126 160 170 Z" fill="{leaf}"/>',
        f'<path d="M160 142 C196 132 214 108 218 78 C188 82 168 100 160 142 Z" fill="{leaf}"/>',
        f'<path d="M160 110 C130 100 116 82 114 58 C140 62 156 78 160 110 Z" fill="{leaf}" opacity="0.86"/>',
        f'<path d="M160 84 C188 76 200 60 202 40 C178 44 166 58 160 84 Z" fill="{leaf}" opacity="0.86"/>',
        f'<g stroke="{ink}" stroke-width="1" opacity="0.55" fill="none">',
        f'<path d="M160 170 L128 118 M160 142 L196 92 M160 110 L132 68 M160 84 L190 48"/>',
        f"</g>",
        f'<text x="18" y="26" font-family="serif" font-size="11" fill="{ink}">{family} · 合成图版</text>',
        f'<text x="18" y="228" font-family="serif" font-size="12" fill="{ink}">{accession}</text>',
        f'<text x="302" y="228" text-anchor="end" font-family="serif" font-size="9" fill="{ink}" opacity="0.7">QL</text>',
        f"</g>",
        f"</svg>",
    ]
    return "".join(parts)


@router.get("/specimens/{specimen_id}/image")
def get_image(
    specimen_id: int,
    w: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
    if w not in {"320", "640", "1280"}:
        raise ApiError(400, "INVALID_IMAGE_WIDTH", "图版宽度只接受 320、640、1280")
    width = int(w)
    svg = render_plate_svg(specimen, width)
    return PlainResponse(
        content=svg,
        media_type="image/svg+xml",
        headers={
            "Cache-Control": "public, max-age=3600",
            "ETag": f'"plate-{specimen.id}-{width}"',
            "X-Content-Type-Options": "nosniff",
        },
    )
