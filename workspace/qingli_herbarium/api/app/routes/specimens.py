"""旧台：页码分页、无版本整行覆盖、非幂等审批、固定 1280 图版。"""
from __future__ import annotations

from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response as PlainResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import ReviewEvent, Specimen, User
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
from ..util import now_iso

router = APIRouter()

PAGE_SIZE = 24
PLATE_WIDTH = 1280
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
    page: int = Query(default=0, ge=0),
    _user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> SpecimenListOut:
    status_value = _validate_status(status)
    conditions = []
    if status_value:
        conditions.append(Specimen.status == status_value)
    if family and family.strip():
        conditions.append(Specimen.family == family.strip())
    if collector and collector.strip():
        conditions.append(Specimen.collector.contains(collector.strip()))
    base = select(Specimen)
    count_stmt = select(func.count()).select_from(Specimen)
    for condition in conditions:
        base = base.where(condition)
        count_stmt = count_stmt.where(condition)
    total = db.scalar(count_stmt) or 0
    rows = db.scalars(base.order_by(Specimen.id).offset(page * PAGE_SIZE).limit(PAGE_SIZE)).all()
    return SpecimenListOut(items=[SpecimenOut.model_validate(row) for row in rows], page=page, page_size=PAGE_SIZE, total=total)


@router.get("/specimens/{specimen_id}", response_model=SpecimenOut)
def get_specimen(
    specimen_id: int,
    _user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return SpecimenOut.model_validate(_get_specimen(db, specimen_id))


@router.put("/specimens/{specimen_id}/draft", response_model=SpecimenOut)
def save_draft(
    specimen_id: int,
    payload: DraftIn,
    user: User = Depends(require_reviewer),
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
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
    return SpecimenOut.model_validate(specimen)


@router.post("/specimens/{specimen_id}/approve", response_model=ApproveReceipt)
def approve_specimen(
    specimen_id: int,
    payload: ApproveIn,
    user: User = Depends(require_reviewer),
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
    now = now_iso()
    db.add(
        ReviewEvent(
            specimen_id=specimen.id,
            action="approved",
            actor=user.name,
            note=payload.note,
            command_id=None,
            created_at=now,
        )
    )
    specimen.status = "approved"
    specimen.version += 1
    specimen.updated_at = now
    specimen.updated_by = user.name
    specimen.approved_at = now
    specimen.approved_by = user.name
    db.commit()
    db.refresh(specimen)
    return ApproveReceipt(
        specimen_id=specimen.id,
        status="approved",
        version=specimen.version,
        approved_at=now,
        approved_by=user.name,
        note=payload.note,
    )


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
    db: Session = Depends(get_db),
):
    specimen = _get_specimen(db, specimen_id)
    svg = render_plate_svg(specimen, PLATE_WIDTH)
    return PlainResponse(
        content=svg,
        media_type="image/svg+xml",
        headers={
            "Cache-Control": "public, max-age=3600",
            "ETag": f'"plate-{specimen.id}-{PLATE_WIDTH}"',
            "X-Content-Type-Options": "nosniff",
        },
    )
