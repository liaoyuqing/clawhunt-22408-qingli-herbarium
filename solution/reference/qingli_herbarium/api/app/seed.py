"""初始化/重置数据库并打印确定性摘要。

用法（在 api/ 目录下）:
  python -m app.seed --reset
  python -m app.seed --reset --file path/to/seed.json
  python -m app.seed --hash
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from sqlalchemy import delete, func, select

from .db import get_sessionmaker
from .migrate import apply_migrations
from .models import ApproveCommand, ReviewEvent, Specimen, User, UserContext
from .seed_data import DEFAULT_COUNT, generate_seed
from .util import now_iso

SPECIMEN_FIELDS = [
    "accessionNo", "family", "genus", "species", "collector", "locality",
    "collectionDate", "status", "version", "updatedAt", "updatedBy", "approvedAt", "approvedBy",
]


def _pick(row: dict, *names, default=None):
    for name in names:
        if name in row and row[name] is not None:
            return row[name]
    return default


def _load_seed(seed_file: str | None) -> dict:
    if not seed_file:
        return generate_seed(DEFAULT_COUNT)
    data = json.loads(Path(seed_file).read_text(encoding="utf-8"))
    if "specimens" not in data or "users" not in data:
        raise SystemExit("种子文件必须包含 users 与 specimens 两个数组")
    return data


def _clear(db) -> None:
    for model in (ApproveCommand, ReviewEvent, UserContext, Specimen, User):
        db.execute(delete(model))
    db.commit()


def _insert(db, data: dict) -> None:
    for idx, raw in enumerate(data["users"]):
        db.add(
            User(
                id=_pick(raw, "id", default=idx + 1),
                name=_pick(raw, "name"),
                role=_pick(raw, "role"),
                login_key=_pick(raw, "apiKey", "api_key"),
            )
        )
    for idx, raw in enumerate(data["specimens"]):
        status = _pick(raw, "status", default="pending")
        version = _pick(raw, "version", default={"pending": 1, "draft": 2, "approved": 3}.get(status, 1))
        updated_at = _pick(raw, "updatedAt", "updated_at", default=now_iso())
        db.add(
            Specimen(
                id=_pick(raw, "id", default=idx + 1),
                accession_no=_pick(raw, "accessionNo", "accession_no"),
                family=_pick(raw, "family"),
                genus=_pick(raw, "genus"),
                species=_pick(raw, "species"),
                collector=_pick(raw, "collector"),
                locality=_pick(raw, "locality"),
                collection_date=_pick(raw, "collectionDate", "collection_date", default="2025-01-01"),
                status=status,
                version=version,
                updated_at=updated_at,
                updated_by=_pick(raw, "updatedBy", "updated_by", default="系统导入"),
                approved_at=_pick(raw, "approvedAt", "approved_at", default=None),
                approved_by=_pick(raw, "approvedBy", "approved_by", default=None),
            )
        )
    db.commit()


def content_digest(db) -> str:
    digest = hashlib.sha256()
    specimens = db.execute(select(Specimen).order_by(Specimen.id)).scalars().all()
    for sp in specimens:
        digest.update(
            "|".join(
                str(x)
                for x in (
                    sp.id, sp.accession_no, sp.family, sp.genus, sp.species, sp.collector,
                    sp.locality, sp.collection_date, sp.status, sp.version, sp.updated_at,
                    sp.updated_by, sp.approved_at, sp.approved_by,
                )
            ).encode("utf-8")
        )
        digest.update(b"\n")
    users = db.execute(select(User).order_by(User.id)).scalars().all()
    for u in users:
        digest.update(f"user|{u.id}|{u.name}|{u.role}|{u.login_key}\n".encode("utf-8"))
    return digest.hexdigest()[:16]


def seed_database(reset: bool = False, seed_file: str | None = None) -> tuple[int, int]:
    engine = get_sessionmaker().kw["bind"]
    apply_migrations(engine)
    Session = get_sessionmaker()
    session = Session()
    try:
        if reset:
            _clear(session)
        specimen_count = session.scalar(select(func.count()).select_from(Specimen)) or 0
        user_count = session.scalar(select(func.count()).select_from(User)) or 0
        if specimen_count == 0 and user_count == 0:
            _insert(session, _load_seed(seed_file))
        elif specimen_count == 0 or user_count == 0:
            raise SystemExit("数据库只初始化了一半，请使用 --reset 重新灌入种子")
        return (
            session.scalar(select(func.count()).select_from(Specimen)) or 0,
            session.scalar(select(func.count()).select_from(User)) or 0,
        )
    finally:
        session.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="青栎标本馆种子数据工具")
    parser.add_argument("--reset", action="store_true", help="清空后重新灌入种子")
    parser.add_argument("--file", default=None, help="自定义种子 JSON（含 users 与 specimens）")
    parser.add_argument("--hash", action="store_true", help="打印当前库的确定性摘要")
    args = parser.parse_args(argv)
    if args.reset or args.file:
        specimens, users = seed_database(reset=args.reset, seed_file=args.file)
        print(f"seeded specimens={specimens} users={users}")
    if args.hash:
        session = get_sessionmaker()()
        try:
            digest = content_digest(session)
            specimens = session.scalar(select(func.count()).select_from(Specimen)) or 0
            users = session.scalar(select(func.count()).select_from(User)) or 0
            print(f"specimens={specimens} users={users} digest={digest}")
        finally:
            session.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
